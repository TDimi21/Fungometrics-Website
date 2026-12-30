// An embedded player review must never silently switch to another roster player.
export function initialLibraryPlayer(context, playerId) {
  const selected=context.players.find(player=>player.id===playerId)
  if(playerId && !selected)throw new Error('This player is not available in your video library.')
  return {filter:selected?.id || '',upload:selected?.id || context.players[0]?.id || ''}
}
