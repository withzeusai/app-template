import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Decimal } from "@usehercules/olympus/client";
import { olympusQuery } from "@usehercules/olympus/react-query";
import { api } from "@/olympus/_generated/api";

// A loader's data crosses from the server's render to the browser. This one
// holds the values plain JSON cannot: a decimal, an int64 and bytes.
const valuesQuery = olympusQuery(api.ciE2e.values);

export const Route = createFileRoute("/ci-e2e-values")({
  loader: ({ context }) => context.queryClient.ensureQueryData(valuesQuery),
  component: ValuesPage,
});

function ValuesPage() {
  const { data } = useSuspenseQuery(valuesQuery);
  const kinds = [
    data.price instanceof Decimal ? "decimal" : typeof data.price,
    typeof data.count,
    data.bytes instanceof ArrayBuffer ? "bytes" : typeof data.bytes,
  ];
  return (
    <p data-testid="values">
      {[
        data.price.toString(),
        String(data.count),
        new Uint8Array(data.bytes).join("."),
        ...kinds,
      ].join(" ")}
    </p>
  );
}
