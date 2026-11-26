import { redirect } from "next/navigation";

/** Legacy route retained for bookmarks; the Sales Manager workspace lives at /sales. */
export default function SalesManagerPage() {
  redirect("/sales");
}
