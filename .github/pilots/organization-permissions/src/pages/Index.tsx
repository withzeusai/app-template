import {
  Component,
  useCallback,
  useLayoutEffect,
  useMemo,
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
import { api } from "@/olympus/_generated/api";
import { Button } from "@/components/ui/button";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { SignInButton } from "@/components/ui/signin";
import OrganizationCreation from "./OrganizationCreation";

class DirectoryError extends Component<
  { children: ReactNode; message?: string; onRetry?: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <>
          <p role="alert">
            {this.props.message ??
              "The directory is unavailable for this account."}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              this.props.onRetry?.();
              this.setState({ failed: false });
            }}
          >
            Try again
          </Button>
        </>
      );
    return this.props.children;
  }
}

type Selection = { _id: string; name: string };

type Directory = { scope: string | null; options: Selection[] };
const noOrganizations: Selection[] = [];

// Directory cursors are bound to the account and selected organization. Keep
// earlier pages subscribed so a changed grant can replace the rest of the chain.
function OrganizationPages({
  cursor,
  previous,
  publish,
}: {
  cursor: string | null;
  previous: Selection[];
  publish: (options: Selection[] | null) => void;
}) {
  const page = useQuery(api.directory.organizations, { cursor, limit: 64 });
  const options = useMemo(
    () => (page ? previous.concat(page.items) : null),
    [page, previous],
  );
  const next = page?.cursor;
  useLayoutEffect(() => {
    if (!next) publish(options);
  }, [next, options, publish]);

  return next && options ? (
    <OrganizationPages
      key={next}
      cursor={next}
      previous={options}
      publish={publish}
    />
  ) : null;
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
  const client = useOlympus();
  const [cursor, setCursor] = useState<string | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const access = useQuery(api.reports.access);
  const run = useMutation(api.reports.run);
  const [result, setResult] = useState("");
  async function runReport() {
    if (client.organization !== org) return;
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
            {source.permissions
              .concat(
                (source.associatedPermissions ?? []).map(
                  (grant) =>
                    `${grant.permission} (${grant.associatedRecordTableName}: ${grant.associatedRecordId})`,
                ),
              )
              .join(", ")}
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
  directory,
  submitting,
  select,
}: {
  organization: string | null;
  directory: Directory | null;
  submitting: boolean;
  select: (organization: string | null) => void;
}) {
  const options = directory?.options ?? noOrganizations;
  const complete = directory?.scope === organization;
  const active = options.find((org) => org._id === organization);
  const sole = options.length === 1 ? options[0] : undefined;
  if (!directory) return <p role="status">Loading organizations…</p>;
  if (!options.length) return <p>No organizations available.</p>;
  return (
    <>
      {sole ? (
        <h2>{sole.name}</h2>
      ) : (
        <>
          <label htmlFor="organization">Organization</label>
          <NativeSelect
            id="organization"
            value={active?._id ?? ""}
            disabled={!complete || submitting}
            onChange={(event) => select(event.target.value || null)}
          >
            <NativeSelectOption value="">
              Choose an organization
            </NativeSelectOption>
            {options.map((org) => (
              <NativeSelectOption key={org._id} value={org._id}>
                {org.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </>
      )}
      {complete && active && (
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
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [creation, setCreation] = useState<
    "submitting" | { org: string } | null
  >(null);
  const publish = useCallback(
    (options: Selection[] | null) => {
      if (client.organization !== organization) return;
      if (!options) {
        // A switch restarts every query. Keep the confirmed organization names
        // visible while the new scope loads, with its actions disabled.
        setDirectory((last) => (last?.scope === organization ? null : last));
        return;
      }
      setDirectory({ scope: organization, options });
      // The directory can update before the create mutation replies. Switching
      // scope now would cancel the pending SDK request.
      if (creation === "submitting") return;
      const created = options.find((org) => org._id === creation?.org);
      const active = options.find((org) => org._id === organization);
      const target =
        created?._id ??
        (options.length === 1 ? options[0]._id : active?._id) ??
        null;
      if (created) setCreation(null);
      if (target !== organization) client.setOrganization(target);
    },
    [client, organization, creation],
  );
  function select(org: string | null) {
    setCreation(null);
    client.setOrganization(org);
  }
  return (
    <DirectoryError onRetry={() => setDirectory(null)}>
      <OrganizationPages
        cursor={null}
        previous={noOrganizations}
        publish={publish}
      />
      <OrganizationMenu
        organization={organization}
        directory={directory}
        submitting={creation === "submitting"}
        select={select}
      />
      {creation && creation !== "submitting" && (
        <p role="status">Organization created. Waiting for access…</p>
      )}
      <DirectoryError message="Organization creation is unavailable.">
        <OrganizationCreation
          submitting={creation === "submitting"}
          onStart={() => setCreation("submitting")}
          onFinish={(org) => setCreation(org ? { org } : null)}
        />
      </DirectoryError>
    </DirectoryError>
  );
}

function SignUpButton() {
  const { signinRedirect } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function signUp() {
    setPending(true);
    setError(false);
    const { pathname, search, hash } = window.location;
    try {
      await signinRedirect({
        prompt: "create",
        state: { returnTo: pathname + search + hash },
      });
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <Button variant="outline" disabled={pending} onClick={signUp}>
        Sign up
      </Button>
      {error && <p role="alert">Could not open sign-up. Try again.</p>}
    </>
  );
}

export default function Index() {
  const { isAuthenticated, isLoading } = useOlympusAuth();
  const { user, signOutPending } = useAuth();
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <h1 className="text-3xl font-semibold">Organization access</h1>
      <SignInButton />
      {!isLoading && !isAuthenticated && !user && !signOutPending && (
        <SignUpButton />
      )}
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
