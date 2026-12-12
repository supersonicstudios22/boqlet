import { PageLoading } from "@/components/page-loading";

/** Moving between a project's pages: the project's header stays and the page's place shows the loading mark (P71). */
export default function ProjectPageLoading() {
  return <PageLoading className="min-h-[40vh]" />;
}
