type Registrant = {
  firstName: string;
  lastName: string;
  documentNumber: string;
  address: string;
  phonePrefix: string;
  phone: string;
  email: string;
};

type Person = {
  firstName: string;
  lastName: string;
  mothersFamilyName: string;
  birthDate: string;
};

export type RegistrationConfig = {
  registrant: Registrant;
  caseDescription: string;
  people: Person[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (record: Record<string, unknown>, key: string, path: string) => {
  const value = record[key];

  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${path}.${key} is required`);
  }

  return value.trim();
};

const validDate = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(date.valueOf()) &&
    date.toISOString().slice(0, 10) === value &&
    date <= new Date()
  );
};

export const parseConfig = (value: unknown): RegistrationConfig => {
  if (!isRecord(value) || !isRecord(value.registrant)) {
    throw new Error("registrant is required");
  }

  if (!Array.isArray(value.people) || value.people.length < 1 || value.people.length > 8) {
    throw new Error("people must contain between 1 and 8 applicants");
  }

  const registrant = {
    firstName: text(value.registrant, "firstName", "registrant"),
    lastName: text(value.registrant, "lastName", "registrant"),
    documentNumber: text(value.registrant, "documentNumber", "registrant"),
    address: text(value.registrant, "address", "registrant"),
    phonePrefix: text(value.registrant, "phonePrefix", "registrant"),
    phone: text(value.registrant, "phone", "registrant"),
    email: text(value.registrant, "email", "registrant"),
  };

  if (!/^[A-Z0-9]{4,20}$/.test(registrant.documentNumber)) {
    throw new Error("registrant.documentNumber must be 4-20 uppercase letters or digits");
  }

  if (!/^\+\d{1,4}$/.test(registrant.phonePrefix) || !/^\d{6,15}$/.test(registrant.phone)) {
    throw new Error("registrant phonePrefix or phone is invalid");
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registrant.email)) {
    throw new Error("registrant.email is invalid");
  }

  const people = value.people.map((person, index) => {
    if (!isRecord(person)) {
      throw new Error(`people.${index} is invalid`);
    }

    const parsed = {
      firstName: text(person, "firstName", `people.${index}`),
      lastName: text(person, "lastName", `people.${index}`),
      mothersFamilyName: text(person, "mothersFamilyName", `people.${index}`),
      birthDate: text(person, "birthDate", `people.${index}`),
    };

    if (!validDate(parsed.birthDate)) {
      throw new Error(`people.${index}.birthDate must be a past date in YYYY-MM-DD format`);
    }

    return parsed;
  });

  return {
    registrant,
    caseDescription: text(value, "caseDescription", "registration"),
    people,
  };
};
