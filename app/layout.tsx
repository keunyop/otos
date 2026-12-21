import type { Metadata } from "next";
import { emailReady, member, origin } from "@/lib/auth";
import { Shell } from "@/components/session";
import "./style.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  metadataBase: new URL(origin()),
  title: { default: "okos · One King! One Sound~", template: "%s · okos" },
  description: "Setlists and sheet music for your worship band.",
  openGraph: { siteName: "okos", images: ["/share-image"] },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <a href="#content" className="skip">
          Skip to content
        </a>
        <Shell user={await member()} emailEnabled={emailReady()}>
          <div id="content">{children}</div>
        </Shell>
      </body>
    </html>
  );
}
