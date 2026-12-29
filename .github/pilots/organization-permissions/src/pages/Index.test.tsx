import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import {
  getFunctionPath,
  type FunctionRef,
  type FunctionResult,
} from "@usehercules/olympus/client";
import type { api } from "@/olympus/_generated/api";
import Index from "./Index";

const client = vi.hoisted(() => {
  let selected: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get organization() {
      return selected;
    },
    setOrganization(org: string | null) {
      if (selected === org) return;
      selected = org;
      for (const changed of listeners) changed();
    },
    onOrganizationChange(changed: () => void) {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
});

const atlas = { _id: "atlas", name: "Atlas" };
const beacon = { _id: "beacon", name: "Beacon" };
const cedar = { _id: "cedar", name: "Cedar" };
type Page = { items: (typeof atlas)[]; cursor: string | null };
const pages = new Map<string | null, Page>();
const loadingScopes = new Set<string>();
const auth = { isLoading: false, isAuthenticated: true, signOutPending: false };
const reportAccess = vi.fn(() => ({
  view: true,
  run: client.organization === "atlas",
}));
const profile = { iss: "issuer", sub: "sam" };
const signin = vi.fn();
const signinRedirect = vi.fn();
const createResult = { org: cedar._id, target: cedar._id, revision: 1 };
const createOrganization =
  vi.fn<
    (args: { name: string; requestId: string }) => Promise<typeof createResult>
  >();
let creationPolicy: { items: { allowed: boolean }[]; cursor: null } | undefined;
let grantSources: FunctionResult<typeof api.directory.sources> | undefined;
const directory = {
  canViewGroup: vi.fn((org?: string) => org === "atlas"),
  group: vi.fn((args?: { org?: string; group?: string }) => {
    if (args?.org !== "atlas" || args.group !== "atlas-analysts")
      throw new Error("Group unavailable");
    return { items: [{ owner: "Ada" }], cursor: null };
  }),
};

beforeEach(() => {
  client.setOrganization(null);
  auth.isLoading = false;
  auth.isAuthenticated = true;
  auth.signOutPending = false;
  profile.iss = "issuer";
  profile.sub = "sam";
  signin.mockClear();
  signinRedirect.mockReset();
  createOrganization.mockReset();
  creationPolicy = { items: [{ allowed: false }], cursor: null };
  grantSources = undefined;
  reportAccess.mockReset();
  pages.clear();
  loadingScopes.clear();
  pages.set(null, { items: [], cursor: "first-grant" });
  pages.set("first-grant", { items: [atlas], cursor: "later-grants" });
  pages.set("later-grants", { items: [beacon], cursor: null });
  directory.canViewGroup.mockReset();
  directory.group.mockClear();
});

vi.mock("@usehercules/auth/react", () => ({
  useAuth: () => ({
    ...auth,
    user: auth.isAuthenticated ? { profile } : null,
    signin,
    signinRedirect,
  }),
}));
vi.mock("@usehercules/olympus/react", () => ({
  useOlympus: () => client,
  useOlympusAuth: () => auth,
  useMutation: (ref: FunctionRef) => {
    switch (getFunctionPath(ref)) {
      case "directory:createOrganization":
        return createOrganization;
      case "reports:run":
        return vi.fn();
      default:
        throw new Error("Unexpected mutation " + String(ref));
    }
  },
  useQuery: (
    ref: FunctionRef,
    args?: { cursor?: string | null; org?: string; group?: string },
  ) => {
    switch (getFunctionPath(ref)) {
      case "directory:organizationCreation":
        return creationPolicy;
      case "directory:organizations":
        if (client.organization && loadingScopes.has(client.organization))
          return undefined;
        return pages.get(args?.cursor ?? null);
      case "reports:access":
        return reportAccess();
      case "reports:recent":
        return [
          {
            _id: "report",
            _createdAt: 0,
            author: client.organization + "-reporter",
            couldViewReports: true,
          },
        ];
      case "directory:sources":
        if (grantSources) return grantSources;
        return {
          items: [
            {
              kind: "group",
              name: "Analysts",
              id: args?.org + "-analysts",
              permissions: ["reports.read"],
              canViewGroup: directory.canViewGroup(args?.org),
            },
          ],
          cursor: null,
        };
      case "directory:group":
        return directory.group(args);
      default:
        throw new Error("Unexpected query " + String(ref));
    }
  },
}));

function organizationSelect() {
  return screen.getByRole("combobox", { name: "Organization" });
}

function expectNoDashboard() {
  expect(
    screen.queryByRole("heading", { name: "Grant sources" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Run access report" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/-reporter/)).not.toBeInTheDocument();
  expect(screen.queryByText("Group owner: Ada")).not.toBeInTheDocument();
}

function expectDirectoryLoading() {
  expect(screen.getByText(/loading organizations/i)).toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
}

it("retries a failed directory in the same session and rechecks the active membership", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Index />, { onCaughtError: vi.fn() });
  await user.selectOptions(organizationSelect(), "atlas");
  expect(screen.getByText(/atlas-reporter/)).toBeInTheDocument();

  const unavailable = vi.spyOn(pages, "get").mockImplementation(() => {
    throw new Error("Directory unavailable");
  });
  rerender(<Index />);
  expect(screen.getByRole("alert")).toHaveTextContent(
    /directory is unavailable/i,
  );
  expectNoDashboard();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByRole("alert")).toBeInTheDocument();

  unavailable.mockRestore();
  pages.clear();
  directory.canViewGroup.mockClear();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expectDirectoryLoading();
  expectNoDashboard();
  expect(directory.canViewGroup).not.toHaveBeenCalled();

  pages.set(null, { items: [beacon], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBe("beacon");
  expect(screen.getByText(/beacon-reporter/)).toBeInTheDocument();
  expect(screen.queryByText(/atlas-reporter/)).not.toBeInTheDocument();
});

it("switches directly between organizations after loading every page, including empty pages", async () => {
  const user = userEvent.setup();
  pages.set("later-grants", { items: [beacon], cursor: "last-page" });
  const { rerender } = render(<Index />);
  expectDirectoryLoading();
  expect(client.organization).toBeNull();
  expectNoDashboard();
  pages.set("last-page", { items: [], cursor: null });
  rerender(<Index />);
  expect(organizationSelect()).toHaveValue("");
  await user.selectOptions(organizationSelect(), "atlas");
  expect(organizationSelect()).toHaveValue("atlas");
  expect(screen.getByText(/atlas-reporter/)).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Run access report" }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "View group owner" }));
  expect(screen.getByText("Group owner: Ada")).toBeInTheDocument();

  directory.group.mockClear();
  await user.selectOptions(organizationSelect(), "beacon");
  expect(client.organization).toBe("beacon");
  expect(organizationSelect()).toHaveValue("beacon");
  expect(screen.getByText(/beacon-reporter/)).toBeInTheDocument();
  expect(screen.queryByText(/atlas-reporter/)).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Run access report" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "View group owner" }),
  ).not.toBeInTheDocument();
  await user.selectOptions(organizationSelect(), "atlas");
  expect(screen.queryByText("Group owner: Ada")).not.toBeInTheDocument();
  expect(directory.group).not.toHaveBeenCalled();

  await user.selectOptions(organizationSelect(), "");
  expect(client.organization).toBeNull();
  expect(
    screen.queryByRole("heading", { name: "Grant sources" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/-reporter/)).not.toBeInTheDocument();
});

it("shows an empty directory only after the final empty page arrives", () => {
  pages.clear();
  const { rerender } = render(<Index />);
  expectDirectoryLoading();
  pages.set(null, { items: [], cursor: "continuation" });
  rerender(<Index />);
  expectDirectoryLoading();
  expect(screen.queryByText(/no organizations/i)).not.toBeInTheDocument();

  pages.set("continuation", { items: [], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBeNull();
  expect(screen.getByText(/no organizations/i)).toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expectNoDashboard();
});

it("enters a sole organization after pagination finishes and keeps it selected when a second grant arrives", () => {
  pages.delete("later-grants");
  const { rerender } = render(<Index />);
  expectDirectoryLoading();
  expect(client.organization).toBeNull();
  expectNoDashboard();

  pages.set("later-grants", { items: [], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBe("atlas");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.getByText("Atlas")).toBeInTheDocument();
  expect(screen.getByText(/atlas-reporter/)).toBeInTheDocument();
  expect(screen.getByText(/Analysts: reports.read/)).toBeInTheDocument();

  pages.set("later-grants", { items: [beacon], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBe("atlas");
  expect(organizationSelect()).toHaveValue("atlas");
  expect(screen.getByRole("option", { name: "Beacon" })).toBeInTheDocument();
  expect(screen.getByText(/atlas-reporter/)).toBeInTheDocument();
});

it("keeps the confirmed organization name visible while the client reloads in the new scope", async () => {
  const user = userEvent.setup();
  pages.set(null, { items: [atlas], cursor: null });
  loadingScopes.add("atlas");
  const { rerender } = render(<Index />);
  expect(client.organization).toBe("atlas");
  expect(screen.getByRole("heading", { name: "Atlas" })).toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expectNoDashboard();

  loadingScopes.delete("atlas");
  pages.set(null, { items: [atlas, beacon], cursor: null });
  rerender(<Index />);
  expect(organizationSelect()).toHaveValue("atlas");
  expect(screen.getByText(/atlas-reporter/)).toBeInTheDocument();

  loadingScopes.add("beacon");
  await user.selectOptions(organizationSelect(), "beacon");
  expect(organizationSelect()).toHaveValue("beacon");
  expect(organizationSelect()).toBeDisabled();
  expectNoDashboard();

  loadingScopes.delete("beacon");
  rerender(<Index />);
  expect(organizationSelect()).toBeEnabled();
  expect(screen.getByText(/beacon-reporter/)).toBeInTheDocument();
});

it("replaces a revoked selection with the sole remaining organization and clears it when the last grant disappears", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Index />);
  await user.selectOptions(organizationSelect(), "atlas");
  await user.click(screen.getByRole("button", { name: "View group owner" }));

  pages.set(null, { items: [beacon], cursor: "new-last-page" });
  rerender(<Index />);
  expectDirectoryLoading();
  expect(client.organization).toBe("atlas");
  expectNoDashboard();

  pages.set("new-last-page", { items: [], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBe("beacon");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.getByText("Beacon")).toBeInTheDocument();
  expect(screen.getByText(/beacon-reporter/)).toBeInTheDocument();
  expect(screen.queryByText(/atlas-reporter/)).not.toBeInTheDocument();
  expect(screen.queryByText("Group owner: Ada")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Run access report" }),
  ).not.toBeInTheDocument();

  pages.set(null, { items: [], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBeNull();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.getByText(/no organizations/i)).toBeInTheDocument();
  expectNoDashboard();
});

it("clears a revoked selection when several alternatives remain", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Index />);
  await user.selectOptions(organizationSelect(), "atlas");
  pages.set("first-grant", { items: [beacon, cedar], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBeNull();
  expect(organizationSelect()).toHaveValue("");
  expect(
    screen.queryByRole("option", { name: "Atlas" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Beacon" })).toBeInTheDocument();
  expectNoDashboard();
  await user.selectOptions(organizationSelect(), "cedar");
  expect(screen.getByText(/cedar-reporter/)).toBeInTheDocument();
});

it("stops reading a group's owner when permission to view it is revoked", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Index />);
  await user.selectOptions(organizationSelect(), "atlas");
  expect(directory.group).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "View group owner" }));
  expect(directory.group).toHaveBeenCalledWith({
    org: "atlas",
    group: "atlas-analysts",
  });
  expect(screen.getByText("Group owner: Ada")).toBeInTheDocument();

  directory.group.mockClear();
  directory.canViewGroup.mockReturnValue(false);
  rerender(<Index />);
  expect(screen.getByText(/Analysts: reports.read/)).toBeInTheDocument();
  expect(screen.queryByText("Group owner: Ada")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "View group owner" }),
  ).not.toBeInTheDocument();
  expect(directory.group).not.toHaveBeenCalled();
});

it("shows direct and group grants for individual records when organization-wide access is denied", () => {
  pages.set(null, { items: [atlas], cursor: null });
  reportAccess.mockReturnValue({ view: false, run: false });
  const grant = {
    permission: "reports.read",
    associatedRecordTableName: "reports",
    associatedRecordId: "report-a",
  };
  grantSources = {
    items: [
      {
        kind: "user",
        id: "sam",
        permissions: [],
        associatedPermissions: [grant],
      },
      {
        kind: "group",
        id: "editors",
        name: "Editors",
        canViewGroup: false,
        permissions: [],
        associatedPermissions: [
          {
            ...grant,
            permission: "reports.run",
            associatedRecordId: "report-b",
          },
        ],
      },
    ],
    cursor: null,
  };

  const { rerender } = render(<Index />);
  expect(
    screen.getByText("Direct grants: reports.read (reports: report-a)"),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Editors: reports.run (reports: report-b)"),
  ).toBeInTheDocument();
  expect(screen.queryByText(/atlas-reporter/)).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Run access report" }),
  ).not.toBeInTheDocument();

  grantSources.items[1].permissions = ["reports.read"];
  reportAccess.mockReturnValue({ view: true, run: false });
  rerender(<Index />);
  expect(
    screen.getByText("Editors: reports.read, reports.run (reports: report-b)"),
  ).toBeInTheDocument();
  expect(screen.getByText(/atlas-reporter/)).toBeInTheDocument();
});

it("clears the scope on sign-out and loads the next account's grants after authentication", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Index />);
  await user.selectOptions(organizationSelect(), "atlas");
  auth.isAuthenticated = false;
  rerender(<Index />);
  expect(client.organization).toBeNull();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByText(/atlas-reporter/)).not.toBeInTheDocument();

  auth.isLoading = true;
  pages.set(null, { items: [beacon], cursor: null });
  profile.sub = "another-user";
  rerender(<Index />);
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  auth.isLoading = false;
  auth.isAuthenticated = true;
  rerender(<Index />);
  expect(client.organization).toBe("beacon");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.getByText("Beacon")).toBeInTheDocument();
  expect(screen.queryByText(/atlas-reporter/)).not.toBeInTheDocument();
  expect(screen.getByText(/beacon-reporter/)).toBeInTheDocument();
});

it.each(["iss", "sub"] as const)(
  "drops the previous selection when the signed-in account's %s changes, even with a shared grant",
  async (claim) => {
    const user = userEvent.setup();
    const { rerender } = render(<Index />);
    await user.selectOptions(organizationSelect(), "atlas");
    profile[claim] = "replacement";
    rerender(<Index />);
    expect(client.organization).toBeNull();
    expect(organizationSelect()).toHaveValue("");
    expect(screen.getByRole("option", { name: "Atlas" })).toBeInTheDocument();
    expect(screen.queryByText(/atlas-reporter/)).not.toBeInTheDocument();
  },
);

function createButton() {
  return screen.getByRole("button", { name: "Create organization" });
}

function organizationName() {
  return screen.getByRole("textbox", { name: "Organization name" });
}

function expectNoCreateForm() {
  expect(
    screen.queryByRole("textbox", { name: "Organization name" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Create organization" }),
  ).not.toBeInTheDocument();
}

function holdCreation() {
  let resolve!: (result: typeof createResult) => void;
  const pending = new Promise<typeof createResult>((done) => {
    resolve = done;
  });
  createOrganization.mockReturnValueOnce(pending);
  return () =>
    act(async () => {
      resolve(createResult);
      await pending;
    });
}

it("opens hosted authentication for sign-in or sign-up before showing tenant controls", async () => {
  auth.isAuthenticated = false;
  creationPolicy = { items: [{ allowed: true }], cursor: null };
  const user = userEvent.setup();
  render(<Index />);
  expect(screen.getByText(/sign up/i)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /sign in/i }));
  expect(signin).toHaveBeenCalledOnce();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expectNoDashboard();
  expectNoCreateForm();
});

it("offers sign-up only after a pending sign-out finishes", () => {
  auth.isAuthenticated = false;
  auth.signOutPending = true;
  const { rerender } = render(<Index />);
  expect(screen.getByRole("button", { name: /sign out/i })).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "Sign up" }),
  ).not.toBeInTheDocument();

  auth.signOutPending = false;
  rerender(<Index />);
  expect(screen.getByRole("button", { name: "Sign up" })).toBeEnabled();
});

it("opens hosted sign-up with a return path and hides it after sign-in", async () => {
  const user = userEvent.setup();
  auth.isAuthenticated = false;
  const { rerender } = render(<Index />);
  await user.click(screen.getByRole("button", { name: "Sign up" }));
  expect(signinRedirect).toHaveBeenCalledWith({
    prompt: "create",
    state: { returnTo: "/" },
  });

  auth.isAuthenticated = true;
  rerender(<Index />);
  expect(
    screen.queryByRole("button", { name: "Sign up" }),
  ).not.toBeInTheDocument();
});

it("waits for a pending create receipt when the first membership arrives before it", async () => {
  const user = userEvent.setup();
  creationPolicy = { items: [{ allowed: true }], cursor: null };
  const complete = holdCreation();
  pages.set(null, { items: [], cursor: null });
  const { rerender } = render(<Index />);
  await user.type(organizationName(), "Cedar");
  await user.click(createButton());
  pages.set(null, { items: [cedar], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBeNull();
  expectNoDashboard();
  await complete();
  expect(client.organization).toBe("cedar");
  expect(screen.getByText(/cedar-reporter/)).toBeInTheDocument();
});

it.each([
  { memberships: "zero", items: [] },
  { memberships: "one", items: [atlas] },
  { memberships: "multiple", items: [atlas, beacon] },
])(
  "only offers organization creation with a live allowance for $memberships memberships",
  ({ items }) => {
    pages.set(null, { items, cursor: null });
    creationPolicy = undefined;
    const { rerender } = render(<Index />);
    expectNoCreateForm();
    creationPolicy = { items: [], cursor: null };
    rerender(<Index />);
    expectNoCreateForm();
    creationPolicy = { items: [{ allowed: false }], cursor: null };
    rerender(<Index />);
    expectNoCreateForm();

    creationPolicy = { items: [{ allowed: true }], cursor: null };
    rerender(<Index />);
    expect(organizationName()).toBeEnabled();
    expect(createButton()).toBeInTheDocument();
    creationPolicy = { items: [{ allowed: false }], cursor: null };
    rerender(<Index />);
    expectNoCreateForm();
    expect(createOrganization).not.toHaveBeenCalled();
  },
);

it("allows one outstanding creation and enters the new organization after its directory grant appears", async () => {
  creationPolicy = { items: [{ allowed: true }], cursor: null };
  const complete = holdCreation();
  const user = userEvent.setup();
  const { rerender } = render(<Index />);
  await user.selectOptions(organizationSelect(), "atlas");
  const setOrganization = vi.spyOn(client, "setOrganization");
  await user.type(organizationName(), "Cedar");
  await user.dblClick(createButton());
  expect(createOrganization).toHaveBeenCalledOnce();
  expect(createOrganization).toHaveBeenCalledWith({
    name: "Cedar",
    requestId: expect.stringMatching(/\S/),
  });

  await complete();
  expect(screen.getByText(/organization created/i)).toBeInTheDocument();
  expect(setOrganization).not.toHaveBeenCalledWith("cedar");
  expect(screen.queryByText(/cedar-reporter/)).not.toBeInTheDocument();
  pages.set("later-grants", { items: [beacon, cedar], cursor: null });
  rerender(<Index />);
  expect(organizationSelect()).toHaveValue("cedar");
  expect(screen.getByText(/cedar-reporter/)).toBeInTheDocument();
  expect(screen.queryByText(/atlas-reporter/)).not.toBeInTheDocument();
});

it("retries the same organization creation with the same request ID", async () => {
  creationPolicy = { items: [{ allowed: true }], cursor: null };
  createOrganization.mockRejectedValueOnce(new Error("Response interrupted"));
  createOrganization.mockResolvedValueOnce(createResult);
  const user = userEvent.setup();
  render(<Index />);
  await user.type(organizationName(), "Cedar");
  await user.click(createButton());
  expect(createOrganization).toHaveBeenCalledOnce();
  expect(organizationName()).toHaveValue("Cedar");

  await user.click(createButton());
  const [initial, retry] = createOrganization.mock.calls;
  expect(initial).toEqual([
    { name: "Cedar", requestId: expect.stringMatching(/\S/) },
  ]);
  expect(retry).toEqual(initial);
});

it.each(["sign-out", "account switch"])(
  "ignores a previous account's creation response after %s",
  async (transition) => {
    creationPolicy = { items: [{ allowed: true }], cursor: null };
    const complete = holdCreation();
    const user = userEvent.setup();
    const { rerender } = render(<Index />);
    await user.type(organizationName(), "Cedar");
    await user.click(createButton());
    expect(createOrganization).toHaveBeenCalledOnce();

    if (transition === "sign-out") {
      auth.isAuthenticated = false;
      rerender(<Index />);
      expectNoCreateForm();
    }
    profile.sub = "another-user";
    auth.isAuthenticated = true;
    pages.set(null, { items: [beacon, cedar], cursor: null });
    rerender(<Index />);
    await user.selectOptions(organizationSelect(), "beacon");
    const setOrganization = vi.spyOn(client, "setOrganization");
    await complete();
    expect(setOrganization).not.toHaveBeenCalledWith("cedar");
    expect(organizationSelect()).toHaveValue("beacon");
    expect(screen.getByText(/beacon-reporter/)).toBeInTheDocument();
    expect(screen.queryByText(/cedar-reporter/)).not.toBeInTheDocument();
  },
);
