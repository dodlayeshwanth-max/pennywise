/* Default Supabase project configuration for PennyWise Cloud Sync.
 * Contains ONLY the public Project URL and public Publishable key (safe for frontend apps).
 * Access to rows is strictly enforced by Postgres Row-Level Security (auth.uid() = user_id).
 */
window.PW = window.PW || {};
window.PW.cloudConfig = {
  url: 'https://obiwbblxedkapmdkmfzy.supabase.co',
  anonKey: 'sb_publishable_YlUqlgFLxt5A-Ku9lbmBRQ_Am-63ZSs'
};
