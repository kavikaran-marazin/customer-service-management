
import {
  ContactPayloadError,
  normalizeContactValue,
  normalizeAndValidateContacts,
} from "../src/utils/contactUtils.js";

describe("normalizeContactValue", () => {
  test("normalizes Sri Lankan international phone numbers", () => {
    expect(
      normalizeContactValue("PHONE", "+94 77 123 4567").normalizedValue,
    ).toBe("94771234567");
  });

  test("normalizes Sri Lankan local phone numbers", () => {
    expect(
      normalizeContactValue("PHONE", "0771234567").normalizedValue,
    ).toBe("94771234567");
  });

  test("rejects 9-digit Sri Lankan phone numbers without leading 0 or 94", () => {
    expect(() =>
      normalizeContactValue("PHONE", "771234567"),
    ).toThrow(ContactPayloadError);
  });

  test("rejects non-Sri Lankan phone numbers", () => {
    expect(() =>
      normalizeContactValue("PHONE", "+65 9123 4567"),
    ).toThrow(ContactPayloadError);
  });

  test("normalizes email addresses", () => {
    expect(
      normalizeContactValue("EMAIL", " TEST@GMAIL.COM ").normalizedValue,
    ).toBe("test@gmail.com");
  });

  test("rejects invalid email addresses", () => {
    expect(() =>
      normalizeContactValue("EMAIL", "invalid-email"),
    ).toThrow(ContactPayloadError);
  });
});

describe("normalizeAndValidateContacts", () => {
  test("rejects duplicate normalized phone numbers", () => {
    expect(() =>
      normalizeAndValidateContacts([
        { contact_type: "PHONE", contact_value: "0771234567" },
        { contact_type: "PHONE", contact_value: "+94 77 123 4567" },
      ]),
    ).toThrow(
      expect.objectContaining({
        status: 409,
        message: "Duplicate contacts were submitted",
      }),
    );
  });

  test("rejects empty contacts", () => {
    expect(() => normalizeAndValidateContacts([])).toThrow(
      expect.objectContaining({
        status: 400,
        message: "At least one valid contact is required",
      }),
    );
  });

  test("rejects non-boolean is_primary values", () => {
    expect(() =>
      normalizeAndValidateContacts([
        {
          contact_type: "EMAIL",
          contact_value: "test@gmail.com",
          is_primary: "false",
        },
      ]),
    ).toThrow(
      expect.objectContaining({
        status: 400,
        message: "is_primary must be a boolean",
      }),
    );
  });
});
