import { createHash } from 'node:crypto';

export async function billVerifiedImage({ wallet, walletId, task, ctx, readOutput, direction, readDirections }) {
  // Authorize the wallet before touching provider output or charging anything.
  wallet.status(walletId, ctx);
  if (!task || task.tenant_id !== ctx.tenant_id || task.organization_id !== ctx.organization_id) throw new Error('Image task access denied');
  if (task.status !== 'completed' || !task.output_sha256) throw new Error('Image task is not ready for billing');
  const operation = task.operation_metadata ? JSON.parse(task.operation_metadata) : {};
  if (operation.direction_completion) {
    if (!['front', 'right', 'back', 'left'].includes(direction) || !readDirections) throw new Error('Direction sets require individual verified output billing');
    const references = await readDirections(task);
    const view = references.ordered_sources?.find(item => item.id === direction);
    if (!references.known_pixels_preserved || !references.shared_scene || !view?.sha256 || !view.media_url?.startsWith('data:image/png;base64,')) throw new Error('Invalid direction output');
    const bytes = Buffer.from(view.media_url.split(',')[1], 'base64');
    if (!bytes.length || createHash('sha256').update(bytes).digest('hex') !== view.sha256) throw new Error('Direction output verification failed');
    const result = wallet.debit(walletId, { outputId: `ai-task:${task.ai_task_id}:${direction}`, kind: 'image' }, ctx);
    return { ...result, points: 10, balance: wallet.status(walletId, ctx).balance, task_id: task.ai_task_id, direction, image_url: view.media_url };
  }
  if (direction) throw new Error('Unexpected direction');
  const { bytes } = await readOutput(task);
  if (!bytes?.length || createHash('sha256').update(bytes).digest('hex') !== task.output_sha256) throw new Error('Image output verification failed');
  const kind = task.requested_output_type === 'equirectangular_2_1' ? 'panorama' : 'image';
  const result = wallet.debit(walletId, { outputId: `ai-task:${task.ai_task_id}`, kind }, ctx);
  return { ...result, points: kind === 'panorama' ? 15 : 10, balance: wallet.status(walletId, ctx).balance, task_id: task.ai_task_id };
}
