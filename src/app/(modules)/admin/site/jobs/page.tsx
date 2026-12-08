import JobQueueAdmin from "@/modules/admin/tpl/jobs";
import { getJobQueueAdminAction } from "@/modules/admin/actions/job.action";

// 큐의 건수는 요청할 때마다 Redis에서 읽는다.
export const dynamic = "force-dynamic";

const AdminJobQueuePage = async () => {
  const result = await getJobQueueAdminAction();
  if (!result.success || !result.data)
    return (
      <p role="alert" className="p-6">
        {result.message}
      </p>
    );
  return <JobQueueAdmin data={result.data} />;
};

export default AdminJobQueuePage;
