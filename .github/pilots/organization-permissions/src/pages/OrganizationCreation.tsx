import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@usehercules/olympus/react";
import { api } from "@/backend/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function OrganizationCreation({
  submitting,
  onStart,
  onFinish,
}: {
  submitting: boolean;
  onStart: () => void;
  onFinish: (organization: string | null) => void;
}) {
  const policy = useQuery(api.directory.organizationCreation);
  const create = useMutation(api.directory.createOrganization);
  const [name, setName] = useState("");
  const [error, setError] = useState(false);
  const attempt = useRef<{
    name: string;
    requestId: string;
    pending: boolean;
  } | null>(null);
  const allowed = policy?.items[0]?.allowed === true;
  if (!allowed) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!allowed || !trimmed || attempt.current?.pending) return;
    // A lost reply can follow a committed create. Retry the same name with
    // its original ID so the directory returns the first receipt.
    const requestId =
      attempt.current?.name === trimmed
        ? attempt.current.requestId
        : crypto.randomUUID();
    const request = { name: trimmed, requestId, pending: true };
    attempt.current = request;
    setError(false);
    onStart();
    try {
      const receipt = await create({ name: trimmed, requestId });
      attempt.current = null;
      setName("");
      onFinish(receipt.org);
    } catch {
      request.pending = false;
      setError(true);
      onFinish(null);
    }
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="new-organization-name">Organization name</label>
      <Input
        id="new-organization-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        disabled={submitting}
        required
      />
      <Button type="submit" disabled={submitting || !name.trim()}>
        Create organization
      </Button>
      {error && (
        <p role="alert">The organization could not be created. Try again.</p>
      )}
    </form>
  );
}
