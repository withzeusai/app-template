import { createSerializationAdapter } from "@tanstack/react-router";
import { Decimal } from "@usehercules/olympus/client";

/**
 * Carries an Olympus `Decimal` from the server's render to the browser as its
 * text, so a loader's data may hold one. Olympus's other values (int64s as
 * `bigint`, bytes as `ArrayBuffer`) cross on their own. Registered in
 * `src/start.ts`; without it a page whose data holds a decimal fails to render.
 */
export const decimalAdapter = createSerializationAdapter({
  key: "olympus-decimal",
  test: (value): value is Decimal => value instanceof Decimal,
  toSerializable: (value) => value.toString(),
  fromSerializable: (text) => Decimal.from(text),
});
