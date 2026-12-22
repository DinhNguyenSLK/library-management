/**
 * Fixed function/requirement IDs matching `chucnang.machucnang` (Table 2.20).
 */
export const FUNCTION_IDS = {
  CREATE_READER: 1,
  RENEW_READER: 2,
  MANAGE_READERS: 3,
  RECEIVE_BOOKS: 4,
  SEARCH_BOOKS: 5,
  BORROW_BOOKS: 6,
  RETURN_BOOKS: 7,
  COLLECT_FINES: 8,
  HANDLE_LOST_DAMAGED: 9,
  GENERATE_REPORTS: 10,
  CHANGE_REGULATIONS: 11,
  MANAGE_ACCOUNTS_RBAC: 12,
} as const;

export type FunctionId = (typeof FUNCTION_IDS)[keyof typeof FUNCTION_IDS];
