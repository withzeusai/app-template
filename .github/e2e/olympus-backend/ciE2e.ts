import { Decimal } from "@usehercules/olympus/server";
import { query } from "./_generated/server";

// Values plain JSON cannot hold, which a server-rendered page must carry to
// the browser as what they are: a decimal, an int64 and bytes.
export const values = query({
  args: {},
  handler: () => ({
    price: Decimal.from("12.30"),
    count: 9007199254740993n,
    bytes: new Uint8Array([1, 2, 3]).buffer,
  }),
});
