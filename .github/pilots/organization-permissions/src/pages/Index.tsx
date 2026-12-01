import {
  Component,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  useMutation,
  useOlympus,
  useOlympusAuth,
  useQuery,
} from "@usehercules/olympus/react";
import { useAuth } from "@usehercules/auth/react";
import { api } from "@/backend/.olympus/api";
import { Button } from "@/components/ui/button";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { SignInButton } from "@/components/ui/signin";

class DirectoryError extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return <p role="alert">The directory is unavailable for this account.</p>;
    return this.props.children;
  }
}

type Selection = { _id: string; name: string };

// Directory cursors are bound to the account and selected organization. Keep
// earlier pages subscribed so a changed grant can replace the rest of the chain.
function OrganizationPages({
  cursor,
  previous,
  organization,
}: {
  cursor: string | null;
  previous: Selection[];
  organization: string | null;
}) {
  const page = useQuery(api.directory.organizations, { cursor, limit: 64 });
  const options = page ? previous.concat(page.items) : previous;
  if (page?.cursor) {
    return (
      <OrganizationPages
        key={page.cursor}
        cursor={page.cursor}
        previous={options}
        organization={organization}
      />
    );
  }
  return (
    <OrganizationMenu
      organization={organization}
      options={options}
      complete={!!page}
    />
  );
}

function GroupOwner({ org, group }: { org: string; group: string }) {
  const page = useQuery(api.directory.group, { org, group });
  return (
    <p>
      {page ? `Group owner: ${page.items[0].owner}` : "Loading group owner…"}
    </p>
  );
}

function RecentReports() {
  const rows = useQuery(api.reports.recent);
  if (!rows) return <p role="status">Loading reports…</p>;
  if (!rows.length) return <p>No access reports yet.</p>;
  return (
    <ul>
      {rows.map((row) => (
        <li key={row._id}>
          {row.author} could {row.couldViewReports ? "view" : "not view"}{" "}
          reports at {new Date(row._createdAt).toLocaleString()}.
        </li>
      ))}
    </ul>
  );
}

function OrganizationAccess({ org }: { org: string }) {
  const [cursor, setCursor] = useState<string | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const access = useQuery(api.reports.access);
  const run = useMutation(api.reports.run);
  const [result, setResult] = useState("");
  async function runReport() {
    try {
      await run();
      setResult("Access report saved.");
    } catch {
      setResult("The report could not be saved.");
    }
  }
  const page = useQuery(api.directory.sources, { org, cursor, limit: 20 });
  if (!access || !page) return <p role="status">Loading access…</p>;
  return (
    <>
      <h2>Your report permissions</h2>
      <p>View reports: {access.view ? "Allowed" : "Denied"}</p>
      <p>Run reports: {access.run ? "Allowed" : "Denied"}</p>
      {access.run && <Button onClick={runReport}>Run access report</Button>}
      {result && <p role="status">{result}</p>}
      {access.view && <RecentReports />}
      <h2>Grant sources</h2>
      <ul>
        {page.items.map((source) => (
          <li key={source.id}>
            {source.kind === "user" ? "Direct grants" : source.name}:{" "}
            {source.permissions.join(", ")}
            {source.kind === "group" && source.canViewGroup && (
              <>
                <Button variant="link" onClick={() => setGroup(source.id)}>
                  View group owner
                </Button>
                {group === source.id && (
                  <DirectoryError>
                    <GroupOwner org={org} group={group} />
                  </DirectoryError>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {cursor !== null && (
        <Button variant="outline" onClick={() => setCursor(null)}>
          First page
        </Button>
      )}
      {page.cursor !== null && (
        <Button variant="outline" onClick={() => setCursor(page.cursor)}>
          Next page
        </Button>
      )}
    </>
  );
}

function OrganizationMenu({
  organization,
  options,
  complete,
}: {
  organization: string | null;
  options: Selection[];
  complete: boolean;
}) {
  const client = useOlympus();
  const active = options.find((org) => org._id === organization);
  useEffect(() => {
    if (
      complete &&
      organization &&
      !active &&
      client.organization === organization
    )
      client.setOrganization(null);
  }, [client, organization, active, complete]);

  return (
    <>
      <label htmlFor="organization">Organization</label>
      <NativeSelect
        id="organization"
        value={active?._id ?? ""}
        disabled={options.length === 0}
        aria-busy={!complete}
        onChange={(event) => client.setOrganization(event.target.value || null)}
      >
        <NativeSelectOption value="">
          {!complete && options.length === 0
            ? "Loading organizations…"
            : options.length === 0
              ? "No organizations available"
              : "Choose an organization"}
        </NativeSelectOption>
        {options.map((org) => (
          <NativeSelectOption key={org._id} value={org._id}>
            {org.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {active && (
        <DirectoryError key={active._id}>
          <OrganizationAccess org={active._id} />
        </DirectoryError>
      )}
    </>
  );
}

function SignedIn() {
  const client = useOlympus();
  useLayoutEffect(() => () => client.setOrganization(null), [client]);
  const organization = useSyncExternalStore(
    (changed) => client.onOrganizationChange(changed),
    () => client.organization,
  );
  return (
    <DirectoryError>
      <OrganizationPages
        cursor={null}
        previous={[]}
        organization={organization}
      />
    </DirectoryError>
  );
}

export default function Index() {
  const { isAuthenticated, isLoading } = useOlympusAuth();
  const { user } = useAuth();
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <h1 className="text-3xl font-semibold">Organization access</h1>
      <SignInButton />
      {isLoading ? (
        <p role="status">Checking account…</p>
      ) : (
        isAuthenticated &&
        user && (
          <SignedIn
            key={JSON.stringify([user.profile.iss, user.profile.sub])}
          />
        )
      )}
    </main>
  );
}
