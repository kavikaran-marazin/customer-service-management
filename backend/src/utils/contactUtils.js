
const CONTACT_TYPES = new Set(["EMAIL", "PHONE"]);

export class ContactPayloadError extends Error {
  constructor(message, status = 400, duplicates = []) {
    super(message);
    this.name = "ContactPayloadError";
    this.status = status;
    this.duplicates = duplicates;
  }
}

export const normalizeContactValue = (contactType, contactValue) => {
  if (!CONTACT_TYPES.has(contactType) || typeof contactValue !== "string") {
    throw new ContactPayloadError("Valid contact type and value are required");
  }

  const value = contactValue.trim();

  if (!value) {
    throw new ContactPayloadError("Contact value cannot be empty");
  }

  let normalizedValue;

  if (contactType === "EMAIL") {
    normalizedValue = value.toLowerCase();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(normalizedValue)) {
      throw new ContactPayloadError("Invalid email address");
    }
  } else {
    const digits = value.replace(/\D/g, "");

    // Accept 07XXXXXXXX or 947XXXXXXXX
    if (!/^07\d{8}$/.test(digits) && !/^947\d{8}$/.test(digits)) {
      throw new ContactPayloadError(
        "Invalid Sri Lankan phone number. Use 07XXXXXXXX or +947XXXXXXXX",
      );
    }

    normalizedValue = digits.startsWith("0")
      ? `94${digits.slice(1)}`
      : digits;
  }

  return { value, normalizedValue };
};

export const normalizeAndValidateContacts = (contacts) => {
  if (!Array.isArray(contacts)) {
    throw new ContactPayloadError("Contacts must be an array");
  }

  if (contacts.length === 0) {
    throw new ContactPayloadError("At least one valid contact is required");
  }

  const normalizedContacts = [];
  const seenContacts = new Map();
  const duplicates = [];

  for (const [index, contact] of contacts.entries()) {
    if (!contact || typeof contact !== "object" || Array.isArray(contact)) {
      throw new ContactPayloadError("Valid contact type and value are required");
    }

    if (
      contact.is_primary !== undefined &&
      typeof contact.is_primary !== "boolean"
    ) {
      throw new ContactPayloadError("is_primary must be a boolean");
    }

    const { value, normalizedValue } = normalizeContactValue(
      contact.contact_type,
      contact.contact_value,
    );

    const key = `${contact.contact_type}:${normalizedValue}`;
    const firstIndex = seenContacts.get(key);

    if (firstIndex !== undefined) {
      duplicates.push({
        contact_type: contact.contact_type,
        contact_value: value,
        first_index: firstIndex,
        duplicate_index: index,
      });
    } else {
      seenContacts.set(key, index);
    }

    normalizedContacts.push({
      contact_type: contact.contact_type,
      contact_value: value,
      normalized_value: normalizedValue,
      is_primary: contact.is_primary ?? false,
    });
  }

  if (duplicates.length > 0) {
    throw new ContactPayloadError(
      "Duplicate contacts were submitted",
      409,
      duplicates,
    );
  }

  return normalizedContacts;
};
