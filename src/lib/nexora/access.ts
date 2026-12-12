export type Access = {
  isAdmin: boolean;
  claimOpen: boolean;
};

export function workspaceHome(access: Access) {
  return access.isAdmin || access.claimOpen ? "/admin" : "/dashboard";
}
