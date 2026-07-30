import assert from "node:assert/strict";
import test from "node:test";

import { parseConfig } from "./config.js";

const validConfig = {
  registrant: {
    firstName: "Damian",
    lastName: "Janowski",
    documentNumber: "12345678",
    address: "Street 123, C1000 Buenos Aires",
    phonePrefix: "+54",
    phone: "1112345678",
    email: "damian@example.com",
  },
  caseDescription: "First Polish passport application without PESEL.",
  people: [
    {
      firstName: "Damian",
      lastName: "Janowski",
      mothersFamilyName: "Example",
      birthDate: "1990-01-01",
    },
  ],
};

test("accepts a complete no-PESEL registration", () => {
  assert.deepEqual(parseConfig(validConfig), validConfig);
});

test("rejects an incomplete applicant", () => {
  assert.throws(
    () => parseConfig({ ...validConfig, people: [{ ...validConfig.people[0], birthDate: "" }] }),
    /birthDate is required/,
  );
});
