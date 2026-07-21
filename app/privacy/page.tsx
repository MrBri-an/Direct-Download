import Link from "next/link";
import { connection } from "next/server";

export const metadata = { title: "Privacy | Permitted Media" };

export default async function PrivacyPage() {
  await connection();
  return (
    <main className="privacy-page" id="main-content">
      <Link className="focus-ring" href="/">← Back to Permitted Media</Link>
      <h1>Privacy</h1>
      <p>This application does not intentionally persist pasted links or store media files. It does not create accounts or download histories.</p>
      <p>Your input and results exist temporarily in memory while the page is open and are cleared when you refresh or close it. The application uses no analytics, advertising trackers, or cookies.</p>
      <p>NASA receives the requests needed to resolve supported media and to complete a download. NASA and hosting providers may retain ordinary operational logs. Direct media downloads are handled by NASA and your browser, not by this application.</p>
      <p>Clipboard access occurs only after you select Paste or Copy. You remain responsible for following applicable media usage rules.</p>
    </main>
  );
}
