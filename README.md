# polilla

Browser-assisted registration for the Polish passport waiting list in Buenos Aires.

The program uses a full Chromium browser and resolves the image CAPTCHA automatically via OpenAI Vision. It then selects the no-PESEL service, checks queue capacity, and fills and submits the registration form.

## Setup

Set your OpenAI API key in `.env` (git-ignored):

```
OPENAI_API_KEY=sk-proj-...
```

Complete the private, git-ignored `registration.json` file. Required fields:

- Identity document number
- Full home address
- Phone number
- Email address
- Date of birth
- Mother's family name

Add more entries to `people` to register children or other family members in the same visit.

## Run

Check availability without reserving a place:

```sh
npm start
```

Complete the registration when a place is available:

```sh
npm run submit
```

A successful submission writes the form number and cancellation code to a git-ignored `confirmation-*.json` file.

Run local checks with `npm test` and `npm run check`.
