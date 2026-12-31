export interface LeaderboardItem {
  rank: number;
  grp_id: number;
  card_name: string;
  mana_cost?: string;
  value: number;
  unit: string;
  diff?: number;
}

export interface LeaderboardCategory {
  id: string;
  title: string;
  subtitle: string;
  iconClass: string;
  color: string;
  data: LeaderboardItem[];
}

export interface LeaderboardSection {
  domainId: string;
  domainTitle: string;
  domainSubtitle: string;
  domainIconClass: string;
  domainColor: string;
  categories: LeaderboardCategory[];
}

export interface LeaderboardMove {
  key?: string;
  card_name: string;
  grp_id?: number | null;
  from_rank?: number | null;
  to_rank?: number | null;
  rank_delta?: number | null;
  from_value?: number | null;
  to_value?: number | null;
  value_delta?: number | null;
  is_new?: boolean;
  dropped?: boolean;
}

export interface LeaderboardCategoryChanges {
  changed?: boolean;
  moves: LeaderboardMove[];
}

export interface LeaderboardChangesPayload {
  changed: boolean;
  categories: Record<string, LeaderboardCategoryChanges>;
}
