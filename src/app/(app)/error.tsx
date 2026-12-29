"use client";
import { Button } from "@/components/ui/button";
export default function Failed({ reset }: { reset: () => void }) { return <div className="panel mx-auto max-w-lg p-8 text-center"><h1>This page could not be loaded</h1><p className="mt-2 mb-5 text-mute">Your records are safe. Check your connection and try again.</p><Button onClick={reset}>Try again</Button></div>; }
