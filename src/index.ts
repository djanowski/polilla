import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { chromium, type Page } from "playwright";

import { autoSolveCaptcha } from "./captcha.js";
import { parseConfig, type RegistrationConfig } from "./config.js";

const URL =
  "https://secure.e-konsulat.gov.pl/placowki/164/sprawy-paszportowe/wizyty/formularz";
const SUBMIT = process.argv.includes("--submit");

type Availability = {
  listaTerminow: Array<{ data: string; godzina: string }>;
  wolneMiejscaWKolejce: boolean;
};

type QueueTicket = {
  bilet?: string;
};

type Confirmation = {
  numerFormularza?: string;
  kod?: string;
  wynik?: string;
};

const selectControl = (page: Page, label: string) =>
  page
    .locator("app-select-control")
    .filter({ has: page.locator("mat-label", { hasText: label }) })
    .locator("mat-select");

const selectOption = async (page: Page, label: string, option: string | RegExp) => {
  await selectControl(page, label).click();
  const options = page.getByRole("option");
  await options.first().waitFor({ state: "visible", timeout: 10_000 });
  const texts = await options.allTextContents();
  const index = texts.findIndex((value) =>
    typeof option === "string" ? value.trim().includes(option) : option.test(value.trim()),
  );

  if (index === -1) {
    throw new Error(`Could not select ${label}; available options: ${texts.join(", ")}`);
  }

  await options.nth(index).click();
};

const panelForHeading = (page: Page, name: string | RegExp) =>
  page.getByRole("heading", { name }).locator("xpath=ancestor::mat-expansion-panel[1]");

const fillContactDetails = async (page: Page, config: RegistrationConfig) => {
  const panel = panelForHeading(page, "Dane kontaktowe rejestrującego wizytę");
  const { registrant } = config;

  await panel.getByRole("textbox", { name: "Imię", exact: true }).fill(registrant.firstName);
  await panel.getByRole("textbox", { name: "Nazwisko", exact: true }).fill(registrant.lastName);
  await panel
    .getByRole("textbox", { name: "Numer paszportu lub innego dokumentu tożsamości" })
    .fill(registrant.documentNumber);
  await panel
    .getByRole("textbox", { name: "Ulica nr domu/nr mieszkania, Kod pocztowy, Miasto" })
    .fill(registrant.address);

  const prefix = panel.getByRole("combobox", { name: "Prefiks" });
  await prefix.fill(registrant.phonePrefix);
  await page.getByRole("option", { name: registrant.phonePrefix, exact: true }).click();

  await panel.getByRole("textbox", { name: "Telefon", exact: true }).fill(registrant.phone);
  await panel.getByRole("textbox", { name: "Email", exact: true }).fill(registrant.email);
  await panel.getByRole("textbox", { name: "Opis sprawy", exact: true }).fill(config.caseDescription);
};

const fillPerson = async (page: Page, config: RegistrationConfig, index: number) => {
  const person = config.people[index];
  const panel = panelForHeading(page, `Osoba ${index + 1}`);

  await panel
    .getByRole("checkbox", { name: /^1-SZY PASZPORT 5 LUB 10 LETNI - PESEL NIENADANY$/ })
    .check();
  await panel.getByRole("textbox", { name: "Nazwisko", exact: true }).fill(person.lastName);
  await panel.getByRole("textbox", { name: "Imię", exact: true }).fill(person.firstName);
  await panel
    .getByRole("textbox", { name: "Nazwisko rodowe matki", exact: true })
    .fill(person.mothersFamilyName);
  await panel
    .getByRole("textbox", { name: "Data urodzenia (RRRR-MM-DD)", exact: true })
    .fill(person.birthDate);
};

const clickQueueOffer = async (page: Page) => {
  const offer = page.getByRole("alert").filter({
    hasText: "Czy chcesz zapisać się na listę oczekujących?",
  });
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/rezerwacja-wizyt-paszportowych/lista-oczekujacych") &&
      response.request().method() === "POST",
  );

  await offer.getByRole("button", { name: "Tak", exact: true }).click();
  const response = await responsePromise;
  const ticket = (await response.json()) as QueueTicket;

  if (!response.ok() || !ticket.bilet) {
    throw new Error("The waiting-list place was no longer available");
  }

  const cancellationDialog = page.getByRole("dialog").filter({
    hasText: "Czy na pewno chcesz anulować uzupełnianie formularza?",
  });
  const nextStep = await Promise.race([
    page
      .waitForURL(/regulamin-listy-oczekujacych/, { timeout: 30_000 })
      .then(() => "regulations" as const),
    cancellationDialog
      .waitFor({ state: "visible", timeout: 30_000 })
      .then(() => "cancellation-dialog" as const),
  ]);

  if (nextStep === "cancellation-dialog") {
    await cancellationDialog.getByRole("button", { name: "Tak", exact: true }).click();
    await page.waitForURL(/regulamin-listy-oczekujacych/, { timeout: 30_000 });
  }
};

const acceptRegulations = async (page: Page) => {
  const regulations = page.getByRole("alert").filter({
    hasText: "Czy akceptujesz regulamin listy oczekujących?",
  });

  await regulations.getByRole("button", { name: "Tak", exact: true }).click();
  await page.waitForURL(/sprawy$/, { timeout: 30_000 });
};

const submitRegistration = async (page: Page, config: RegistrationConfig) => {
  await fillContactDetails(page, config);
  await Promise.all(config.people.map((_, index) => fillPerson(page, config, index)));
  await page
    .getByRole("checkbox", { name: /Wyrażam zgodę na przetwarzanie moich danych osobowych/ })
    .check();

  await page.getByRole("button", { name: "Dalej", exact: true }).click();
  const save = page.getByRole("button", { name: "Zapisz", exact: true });

  try {
    await save.waitFor({ state: "visible", timeout: 10_000 });
  } catch {
    const alerts = await page.getByRole("alert").allTextContents();
    throw new Error(`The form did not pass validation: ${alerts.join(" ")}`);
  }

  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/formularze/dane-paszportowy/kolejkowy") &&
      response.request().method() === "POST",
  );
  await save.click();

  const response = await responsePromise;
  const confirmation = (await response.json()) as Confirmation;

  if (
    !response.ok() ||
    confirmation.wynik !== "zapisano" ||
    !confirmation.numerFormularza ||
    !confirmation.kod
  ) {
    throw new Error(`Registration failed: ${JSON.stringify(confirmation)}`);
  }

  const filename = `confirmation-${confirmation.numerFormularza.replaceAll(
    /[^A-Za-z0-9_-]/g,
    "_",
  )}.json`;
  await writeFile(filename, `${JSON.stringify(confirmation, null, 2)}\n`, { mode: 0o600 });

  await page
    .getByRole("dialog")
    .filter({ hasText: "Dziękujemy za zapisanie się na liście oczekujących." })
    .waitFor({ state: "visible", timeout: 10_000 })
    .catch(() => console.warn("Registration succeeded, but the success dialog did not appear."));

  console.log(`Registered successfully. Confirmation saved to ${filename}.`);
  console.log(`Form number: ${confirmation.numerFormularza}`);
  console.log(`Code: ${confirmation.kod}`);
};

const loadConfig = async () => {
  const filename = path.resolve("registration.json");
  const contents = await readFile(filename, "utf8");
  return parseConfig(JSON.parse(contents) as unknown);
};

const main = async () => {
  const config = await loadConfig();
  const browser = await chromium.launch({ headless: false });

  try {
    const page = await browser.newPage({ locale: "pl-PL", viewport: null });
    await page.goto(URL, { waitUntil: "networkidle", timeout: 60_000 });

    console.log("Solving CAPTCHA with OpenAI...");
    await autoSolveCaptcha(page);
    console.log("CAPTCHA accepted. Checking waiting-list capacity...");
    await selectControl(page, "Rodzaj usługi").waitFor({ state: "visible", timeout: 30_000 });

    await selectOption(page, "Rodzaj usługi", /bez numer.*PESEL/i);
    const count = config.people.length;
    const availabilityPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/rezerwacja-wizyt-paszportowych/terminy/") &&
        response.request().method() === "POST",
    );
    await selectOption(page, "Chcę zarezerwować termin dla", new RegExp(`^${count}\\s`));

    const response = await availabilityPromise;
    const availability = (await response.json()) as Availability;

    if (!response.ok()) {
      throw new Error(`Availability check failed with HTTP ${response.status()}`);
    }

    if (availability.listaTerminow.length > 0) {
      console.log("Immediate appointments are available; no waiting-list registration was attempted.");
      return;
    }

    if (!availability.wolneMiejscaWKolejce) {
      console.log("The waiting list is currently full.");
      return;
    }

    if (!SUBMIT) {
      console.log("A waiting-list place is available. Run npm run submit to register.");
      return;
    }

    await clickQueueOffer(page);
    await acceptRegulations(page);
    await submitRegistration(page, config);
  } finally {
    await browser.close();
  }
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
