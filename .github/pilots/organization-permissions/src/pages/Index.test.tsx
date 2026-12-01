import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { getFunctionPath, type FunctionRef } from "@usehercules/olympus/client";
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
const signinRedirect = vi.fn();
const auth = { isLoading: false, isAuthenticated: true };
const profile = { iss: "issuer", sub: "sam" };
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
  signinRedirect.mockReset();
  auth.isLoading = false;
  auth.isAuthenticated = true;
  profile.iss = "issuer";
  profile.sub = "sam";
  pages.clear();
  loadingScopes.clear();
  pages.set(null, { items: [], cursor: "first-grant" });
  pages.set("first-grant", { items: [atlas], cursor: "later-grants" });
  pages.set("later-grants", { items: [beacon], cursor: null });
  directory.canViewGroup.mockReset();
  directory.group.mockClear();
});

vi.mock("@/components/ui/signin", () => ({ SignInButton: () => null }));
vi.mock("@usehercules/auth/react", () => ({
  useAuth: () => ({
    user: auth.isAuthenticated ? { profile } : null,
    signinRedirect,
  }),
}));
vi.mock("@usehercules/olympus/react", () => ({
  useOlympus: () => client,
  useOlympusAuth: () => auth,
  useMutation: () => vi.fn(),
  useQuery: (
    ref: FunctionRef,
    args?: { cursor?: string | null; org?: string; group?: string },
  ) => {
    switch (getFunctionPath(ref)) {
      case "directory:organizations":
        if (client.organization && loadingScopes.has(client.organization))
          return undefined;
        return pages.get(args?.cursor ?? null);
      case "reports:access":
        return { view: true, run: client.organization === "atlas" };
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
