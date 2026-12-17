import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { dataService } from "@/services/database";
import { analyticsAccounts } from "@/lib/analyticsAccounts";
import type { Challenge } from "@/services/types";

/**
 * The account a dashboard page shows, kept in the address as `?account=<challenge id>`
 * so shortcuts and bookmarks open the same account. Loads the trader's challenges for the list;
 * if that read fails the page simply keeps showing its main account.
 */
export function useChosenAccount() {
  const [params, setParams] = useSearchParams();
  const chosen = params.get("account") || undefined;
  const { user } = useAuth();
  const userId = user?.userId;
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  useEffect(() => {
    if (!userId) { setChallenges([]); return; }
    let active = true;
    dataService.getChallenges(userId)
      .then(list => { if (active) setChallenges(list); })
      .catch(() => { /* the picker is extra; the page still shows the main account */ });
    return () => { active = false; };
  }, [userId]);
  const choices = useMemo(() => analyticsAccounts(challenges), [challenges]);
  const choose = (id: string) => setParams(prev => { const next = new URLSearchParams(prev); next.set("account", id); return next; }, { replace: true });
  return { chosen, choices, choose, challenges };
}

/** A labelled account select; shown only when the trader has more than one account. */
export default function AccountPicker({ value, choices, onChoose, testId = "account-picker" }: {
  value: string | undefined;
  choices: Array<{ id: string; label: string }>;
  onChoose: (id: string) => void;
  testId?: string;
}) {
  if (choices.length < 2) return null;
  return (
    <label className="flex w-full flex-col gap-1 text-xs text-muted-foreground sm:w-auto">
      Account
      <select data-testid={testId} value={value ?? ""} onChange={e => onChoose(e.target.value)} className="h-9 w-full rounded-lg border bg-background px-2 text-sm text-foreground sm:min-w-[14rem]">
        {!value && <option value="">Choose an account</option>}
        {choices.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
      </select>
    </label>
  );
}
