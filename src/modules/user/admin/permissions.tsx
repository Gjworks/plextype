"use client";

import { useState, useTransition } from "react";
import { KeyRound, Save } from "lucide-react";
import Button from "@components/button/Button";
import { AdminEmptyState, AdminPage, AdminPanel } from "@/core/components/admin/AdminPageTemplate";
import {
  updatePermissionGrantAdminAction,
  type PermissionGrantData,
  type PermissionGrantView,
} from "@/modules/user/actions/permission-grant.action";

const optionClass = "inline-flex items-center gap-2 text-sm text-gray-600 dark:text-dark-300";

const PermissionRow = ({ permission, groups }: { permission: PermissionGrantView; groups: PermissionGrantData["groups"] }) => {
  const [allMembers, setAllMembers] = useState(permission.allMembers);
  const [groupIds, setGroupIds] = useState<number[]>(permission.groupIds);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [pending, startTransition] = useTransition();

  const toggleGroup = (groupId: number) => {
    setGroupIds((current) => (current.includes(groupId) ? current.filter((id) => id !== groupId) : [...current, groupId]));
  };

  const save = () => {
    setMessage("");
    startTransition(async () => {
      const result = await updatePermissionGrantAdminAction({ key: permission.key, allMembers, groupIds });
      setSuccess(result.success);
      setMessage(result.message);
    });
  };

  return (
    <AdminPanel
      title={permission.label}
      description={permission.description ? `${permission.description} (${permission.key})` : permission.key}
      action={<Button type="button" className="shrink-0 whitespace-nowrap" icon={<Save size={14} />} isLoading={pending} onClick={save}>저장</Button>}
    >
      <fieldset disabled={pending} className="flex flex-wrap gap-x-6 gap-y-3 px-4 py-4">
        <legend className="sr-only">{permission.label} 권한을 받는 대상</legend>
        <label className={optionClass}>
          <input type="checkbox" checked={allMembers} onChange={(event) => setAllMembers(event.target.checked)} />
          로그인한 모든 회원
        </label>
        {groups.map((group) => (
          <label key={group.id} className={optionClass}>
            <input type="checkbox" checked={allMembers || groupIds.includes(group.id)} disabled={allMembers} onChange={() => toggleGroup(group.id)} />
            {group.groupTitle || group.groupName}
          </label>
        ))}
      </fieldset>
      {message && (
        <p role={success ? "status" : "alert"} className={`border-t border-gray-100 px-4 py-3 text-sm dark:border-dark-800 ${success ? "text-green-700 dark:text-green-400" : "text-red-500"}`}>
          {message}
        </p>
      )}
    </AdminPanel>
  );
};

export default function PermissionGrantAdmin({ initial }: { initial: PermissionGrantData }) {
  return (
    <AdminPage
      eyebrow="Users"
      title="기능 권한"
      description="설치한 기능이 선언한 권한을 회원 그룹에 맡깁니다. 관리자는 모든 권한을 가지며, 대상을 고르지 않은 권한은 관리자만 쓸 수 있습니다."
      icon={<KeyRound size={13} />}
    >
      {initial.permissions.length > 0 ? (
        <div className="space-y-6">
          {initial.permissions.map((permission) => (
            <PermissionRow key={permission.key} permission={permission} groups={initial.groups} />
          ))}
        </div>
      ) : (
        <AdminEmptyState title="선언된 기능 권한이 없습니다." description="권한을 선언한 기능을 설치하면 여기에 나타납니다." />
      )}
    </AdminPage>
  );
}
