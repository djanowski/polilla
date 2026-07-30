import { type Page } from "playwright";

const solveWithOpenAI = async (page: Page): Promise<string> => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY environment variable must be set for CAPTCHA solving");
  }

  const img = page.locator('img[alt="Weryfikacja obrazkowa"]');
  const screenshot = await img.screenshot({ type: "png" });
  const b64 = screenshot.toString("base64");

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "gpt-4o",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Read the characters from this CAPTCHA image exactly as shown. Return only the text, nothing else.",
            },
            {
              type: "image_url",
              image_url: { url: `data:image/png;base64,${b64}`, detail: "high" },
            },
          ],
        },
      ],
      max_tokens: 20,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`OpenAI API error ${res.status}: ${body}`);
  }

  const data = (await res.json()) as {
    choices: Array<{ message: { content: string } }>;
  };

  return data.choices[0].message.content.trim();
};

export const autoSolveCaptcha = async (page: Page): Promise<void> => {
  const maxRetries = 3;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    if (attempt > 0) {
      await page.getByRole("button", { name: /Odśwież/ }).click();
      await page.waitForTimeout(1500);
    }

    const text = await solveWithOpenAI(page);
    await page.getByRole("textbox", { name: "Znaki z obrazka" }).fill(text);

    const responsePromise = page.waitForResponse(
      (r) => r.url().includes("/u-captcha/sprawdz") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: /Dalej/ }).click();
    const response = await responsePromise;
    const result = (await response.json()) as { ok?: boolean };

    if (response.ok() && result.ok) {
      await page.waitForTimeout(1000);
      return;
    }

    console.log(`CAPTCHA attempt ${attempt + 1} failed, retrying...`);
  }

  throw new Error(`CAPTCHA could not be solved after ${maxRetries} attempts`);
};
