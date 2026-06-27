import {
  Banknote,
  Bot,
  Building2,
  CircleDollarSign,
  FolderOpen,
  Handshake,
  LayoutDashboard,
  LineChart,
  ListChecks,
  Mail,
  MessageSquareQuote,
  Palette,
  PieChart,
  Plug,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SplitSquareVertical,
  TrendingUp,
  Trophy,
  UserCog,
  Users,
  Wrench,
} from "lucide-react";

/** App navigation, shared by the sidebar and the header's page title. */

export type NavItem = {
  title: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
};
export type NavGroup = {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
};

export const dashboard: NavItem = { title: "Overview", url: "/overview", icon: LayoutDashboard };
/** Engage — the curated X briefing. A daily-return surface, peer of Overview. */
export const engage: NavItem = { title: "Engage", url: "/engage", icon: Sparkles };
/** Growth — revenue projection: the path to $1M/$2M/$5M ARR and the cap it supports. */
export const growth: NavItem = { title: "Growth", url: "/growth", icon: LineChart };

export const groups: NavGroup[] = [
  {
    label: "Round",
    icon: CircleDollarSign,
    items: [
      { title: "Setup", url: "/round/setup", icon: SlidersHorizontal },
      { title: "People & Equity", url: "/round/people-equity", icon: UserCog },
      { title: "Cap Table", url: "/round/cap-table", icon: PieChart },
      { title: "Use of Funds", url: "/round/use-of-funds", icon: Banknote },
      { title: "Returns & Payouts", url: "/round/returns", icon: TrendingUp },
      { title: "Founder Outcomes", url: "/round/founder-outcomes", icon: Trophy },
    ],
  },
  {
    label: "CRM",
    icon: Handshake,
    items: [
      { title: "Investors", url: "/crm/investors", icon: Users },
      { title: "Pipeline", url: "/crm/pipeline", icon: SplitSquareVertical },
      { title: "Tasks", url: "/crm/tasks", icon: ListChecks },
      { title: "Outreach", url: "/crm/outreach", icon: Mail },
    ],
  },
  {
    label: "Agent",
    icon: Bot,
    items: [
      { title: "Approvals", url: "/agent/approvals", icon: ShieldCheck },
      { title: "Skills", url: "/agent/skills", icon: Wrench },
    ],
  },
  {
    label: "Settings",
    icon: Settings,
    items: [
      { title: "Connectors", url: "/settings/connectors", icon: Plug },
      { title: "Company", url: "/settings/company", icon: Building2 },
      { title: "Voice & tone", url: "/settings/voice", icon: MessageSquareQuote },
      { title: "Branding", url: "/settings/branding", icon: Palette },
    ],
  },
];

export function isActive(pathname: string, url: string): boolean {
  return pathname === url || pathname.startsWith(`${url}/`);
}

/** Routes shown in the header but not in the main nav groups. */
const extraTitles: NavItem[] = [{ title: "Files", url: "/files", icon: FolderOpen }];

/** Title for the header, from the deepest nav item matching the pathname. */
export function pageTitle(pathname: string): string {
  const items = [dashboard, engage, growth, ...groups.flatMap((g) => g.items), ...extraTitles];
  let best: NavItem | undefined;
  for (const item of items) {
    if (isActive(pathname, item.url) && item.url.length > (best?.url.length ?? 0)) {
      best = item;
    }
  }
  return (best ?? dashboard).title;
}
