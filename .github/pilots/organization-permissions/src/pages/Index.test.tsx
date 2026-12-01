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
type Page = { items: (typeof atlas)[]; cursor: string | null };
const pages = new Map<string | null, Page>();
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
  auth.isLoading = false;
  auth.isAuthenticated = true;
  profile.iss = "issuer";
  profile.sub = "sam";
  pages.clear();
  pages.set(null, { items: [], cursor: "first-grant" });
  pages.set("first-grant", { items: [atlas], cursor: "later-grants" });
  pages.set("later-grants", { items: [beacon], cursor: null });
  directory.canViewGroup.mockReset();
  directory.group.mockClear();
});

vi.mock("@/components/ui/signin", () => ({ SignInButton: () => null }));
vi.mock("@usehercules/auth/react", () => ({
  useAuth: () => ({ user: auth.isAuthenticated ? { profile } : null }),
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

it("switches directly between grants on different pages after an empty first page", async () => {
  const user = userEvent.setup();
  render(<Index />);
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

it("distinguishes a pending directory from an empty one and lets the user select a sole grant", async () => {
  const user = userEvent.setup();
  pages.clear();
  const { rerender } = render(<Index />);
  expect(organizationSelect()).toBeDisabled();
  expect(screen.getByRole("option", { name: /loading/i })).toBeInTheDocument();

  pages.set(null, { items: [], cursor: null });
  rerender(<Index />);
  expect(organizationSelect()).toBeDisabled();
  expect(
    screen.getByRole("option", { name: /no organizations/i }),
  ).toBeInTheDocument();

  pages.set(null, { items: [beacon], cursor: null });
  rerender(<Index />);
  expect(organizationSelect()).toHaveValue("");
  expect(client.organization).toBeNull();
  expect(screen.getByRole("option", { name: "Beacon" })).toBeInTheDocument();
  await user.selectOptions(organizationSelect(), "beacon");
  expect(screen.getByText(/beacon-reporter/)).toBeInTheDocument();
});

it("retains the selected grant while its page loads and clears the scope when the grant disappears", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Index />);
  await user.selectOptions(organizationSelect(), "beacon");

  pages.set("first-grant", { items: [atlas], cursor: "updated-grants" });
  rerender(<Index />);
  expect(client.organization).toBe("beacon");
  expect(screen.queryByText(/beacon-reporter/)).not.toBeInTheDocument();

  pages.set("updated-grants", { items: [], cursor: null });
  rerender(<Index />);
  expect(client.organization).toBeNull();
  expect(organizationSelect()).toHaveValue("");
  expect(
    screen.queryByRole("option", { name: "Beacon" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Atlas" })).toBeInTheDocument();
  expect(screen.queryByText(/beacon-reporter/)).not.toBeInTheDocument();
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
  expect(organizationSelect()).toHaveValue("");
  expect(
    screen.queryByRole("option", { name: "Atlas" }),
  ).not.toBeInTheDocument();
  await user.selectOptions(organizationSelect(), "beacon");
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
