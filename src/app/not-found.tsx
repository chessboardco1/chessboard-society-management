import Link from "next/link";
export default function NotFound() {
  return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1>This page was not found</h1><p className="mt-2 text-mute">The record may have been moved, or the address is not right.</p><Link href="/" className="link mt-4 inline-block">Go to the first page</Link></div></main>;
}
