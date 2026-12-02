import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { olympusQuery } from "@usehercules/olympus/react-query";
import { api } from "@/olympus/_generated/api";

// A query that only runs in the browser, after hydration: it answers only once
// the Olympus client is allowed to send requests, so it shows whether a
// signed-out visitor's client was released. Its data is live: the name
// follows the user's document with no reload.
const currentUserQuery = olympusQuery(api.users.getCurrentUser);

export const Route = createFileRoute("/ci-e2e-live")({
  component: LivePage,
});

function LivePage() {
  const { data, isPending } = useQuery(currentUserQuery);
  let text = "pending";
  if (!isPending) text = data == null ? "anonymous result" : (data.email ?? "");
  return (
    <>
      <p data-testid="live-user">{text}</p>
      <p data-testid="live-name">{data?.name ?? ""}</p>
    </>
  );
}
