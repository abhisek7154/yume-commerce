export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireValue(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}
export function field(input, name, max = 160) {
  const value = input?.[name];
  requireValue(
    typeof value === "string" && value.trim() && value.trim().length <= max,
    400,
    "Please enter a valid " + name + ".",
  );
  return value.trim();
}
export function integer(value, min, max, label) {
  requireValue(
    typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= min &&
      value <= max,
    400,
    "Invalid " + label + ".",
  );
  return value;
}
