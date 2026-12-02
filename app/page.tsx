"use client";

import dynamic from "next/dynamic";

// Client-only: the session depends on the browser's local date and time.
const App = dynamic(() => import("@/components/App"), { ssr: false });

export default function Page() {
  return <App />;
}
