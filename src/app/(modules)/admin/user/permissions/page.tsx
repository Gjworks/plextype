import PermissionGrantAdmin from "@/modules/user/admin/permissions";
import { getPermissionGrantsAdminAction } from "@/modules/user/actions/permission-grant.action";

const Page = async () => {
  const result = await getPermissionGrantsAdminAction();
  if (!result.success || !result.data)
    return (
      <p role="alert" className="p-6">
        {result.message}
      </p>
    );
  return <PermissionGrantAdmin initial={result.data} />;
};

export default Page;
