import { PageLoading } from "@/components/page-loading";

/**
 * Moving to another page of the org: the shell stays and the page's place shows the loading mark until the page is
 * there (P71), not the old page with no sign that the click was taken. The mark fades in after 200 ms, so a quick
 * move shows nothing.
 */
export default function OrgPageLoading() {
  return <PageLoading className="min-h-[40vh]" />;
}
