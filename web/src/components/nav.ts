import type { IconName } from "./icons";

export type NavItem = { href: string; label: string; icon: IconName; text: string };

/** Every section of the app, grouped for the sidebar and the Menu page. */
export const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Plan",
    items: [
      { href: "/todo", label: "To-Do", icon: "todo", text: "My Day, lists and reminders" },
      { href: "/calendar", label: "Calendar", icon: "calendar", text: "Events and repeats" },
      { href: "/notes", label: "Notes", icon: "notes", text: "Notes, checklists and tags" },
    ],
  },
  {
    label: "Money",
    items: [
      { href: "/cashflow", label: "Cashflow", icon: "cashflow", text: "Accounts, spending, budgets and bills" },
      { href: "/wealth", label: "Wealth", icon: "wealth", text: "Net worth, assets and goals" },
    ],
  },
  {
    label: "Life",
    items: [
      { href: "/fitness", label: "Fitness", icon: "fitness", text: "Workouts, food and activity" },
      { href: "/travel", label: "Travel", icon: "travel", text: "Your map, trips and checklists" },
      { href: "/journey", label: "My Journey", icon: "journey", text: "Milestones, goals and the Realm" },
    ],
  },
  {
    label: "Records",
    items: [
      { href: "/vault", label: "Vault", icon: "vault", text: "Passwords and secrets" },
      { href: "/ids", label: "My IDs", icon: "id", text: "Passports, licences and expiry reminders" },
      { href: "/files", label: "My Files", icon: "folder", text: "Documents in your own Drive or OneDrive" },
    ],
  },
];
