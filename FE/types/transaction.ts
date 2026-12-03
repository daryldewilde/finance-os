export type TransactionApiRecord = {
  id: number;
  user_id: number;
  account_id?: number | null;
  category_id?: number | null;
  category_name?: string | null;
  merchant: string;
  description?: string | null;
  amount: number;
  transaction_type: string;
  transaction_date: string;
  status: string;
  source: string;
  notes?: string | null;
  external_reference?: string | null;
  created_at?: string;
};

export type CreateTransactionPayload = {
  account_id?: number | null;
  category_id?: number | null;
  category_name?: string | null;
  merchant: string;
  description?: string | null;
  amount: number;
  transaction_type: "income" | "expense";
  transaction_date: string;
  status?: string;
  source?: string;
  notes?: string | null;
  tag_ids?: number[];
};

export type TransactionListItem = {
  merchant: string;
  category: string;
  date: string;
  amount: number;
};
