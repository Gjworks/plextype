import AuditLogAdmin from "@/modules/admin/tpl/auditLog";
import { getAuditLogListAdminAction } from "@/modules/admin/actions/audit.action";

const AdminAuditLogPage = async ({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; action?: string; actor?: string }>;
}) => {
  const { page, action, actor } = (await searchParams) || {};
  const result = await getAuditLogListAdminAction({ page: page ?? "1", action, actorName: actor });

  return (
    <AuditLogAdmin
      items={result.data?.items ?? []}
      navigation={result.data?.navigation ?? { totalCount: 0, totalPages: 0, page: 1, listCount: 0 }}
      filter={{ action: action ?? "", actor: actor ?? "" }}
      errorMessage={result.success ? null : result.message}
    />
  );
};

export default AdminAuditLogPage;
