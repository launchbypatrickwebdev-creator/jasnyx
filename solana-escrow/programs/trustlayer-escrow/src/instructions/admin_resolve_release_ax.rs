use anchor_lang::prelude::*;

use crate::instructions::release_ax::{admin_release_ax_handler, ReleaseAx};

/// Admin-only atomic Ax release that can resolve an active, fully funded deal even after
/// expiry or before the parties' earliest-settlement timestamp.
pub fn admin_resolve_release_ax_handler<'info>(
    ctx: Context<'info, ReleaseAx<'info>>,
    deal_id: u64,
) -> Result<()> {
    admin_release_ax_handler(ctx, deal_id)
}
