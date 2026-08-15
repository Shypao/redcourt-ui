"use client";

/* eslint-disable @next/next/no-img-element -- Raw local logo avoids the image optimizer 400 response in Vinext. */
import Link from "next/link";
import { usePathname } from "next/navigation";

const groups = [
  { label: "Dashboard", items: [["Overview", "/"], ["Live Court Status", "/#courts"]] },
  { label: "Players", items: [["Player List", "/players"], ["Leaderboards", "/leaderboard"]] },
  { label: "Front Desk", items: [["Walk-in Registration", "/front-desk"], ["Reservations", "/reservations"]] },
  { label: "Queue Management", items: [["Waiting Queue", "/#queue"], ["Standby & Pairing", "/#standby"]] },
  { label: "Operations", items: [["Billing & Payments", "/reports-activity#billing"], ["Reports & Activity", "/reports-activity"]] },
] as const;

export default function AppNav() {
  const pathname = usePathname();
  return <aside className="v2-sidebar">
    <Link href="/" className="v2-brand"><span className="v2-brand-mark"><img src="/cba-logo.png" alt="CBA" width={46} height={46}/></span><span><strong>RedCourt</strong><small>Queueing Center 2.0</small></span></Link>
    <nav aria-label="Main navigation">{groups.map((group) => <section key={group.label}><p>{group.label}</p>{group.items.map(([label, href]) => <Link className={pathname === href || (href !== "/" && pathname.startsWith(href.split("#")[0])) ? "active" : ""} href={href} key={href}>{label}</Link>)}</section>)}</nav>
    <div className="v2-live"><i/> Front desk online</div>
  </aside>;
}
