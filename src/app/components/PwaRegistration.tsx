"use client";

import { useEffect } from "react";

export default function PwaRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js")
      .catch((error: unknown) => console.error("Could not register the application service worker.", error));
  }, []);

  return null;
}
