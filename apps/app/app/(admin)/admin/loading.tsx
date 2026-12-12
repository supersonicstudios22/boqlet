import { PageLoading } from "@/components/page-loading";

/** Moving between the admin console's sections: the console's rail stays and the section shows the loading mark (P71). */
export default function AdminPageLoading() {
  return <PageLoading className="min-h-[40vh]" />;
}
