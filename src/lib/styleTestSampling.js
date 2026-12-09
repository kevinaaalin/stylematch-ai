export const STYLE_TEST_EXTRA_GROUPS = { A: "A", B: "B" };

export function createStyleTestQuestionSet(manifest, options = {}) {
  const normalizedOptions = typeof options === "function" ? { random: options } : options;
  const random = normalizedOptions.random || Math.random;
  const extraGroup = normalizedOptions.extraGroup === STYLE_TEST_EXTRA_GROUPS.B ? STYLE_TEST_EXTRA_GROUPS.B : STYLE_TEST_EXTRA_GROUPS.A;
  const splitIndex = Math.ceil(manifest.length / 2);
  const extraStyles = extraGroup === STYLE_TEST_EXTRA_GROUPS.A ? manifest.slice(0, splitIndex) : manifest.slice(splitIndex);

  const firstPass = manifest.map((item) => {
    const variants = item.variants?.length ? item.variants : [item.src];
    const selectedIndex = Math.floor(random() * variants.length);
    return { ...item, id: `${item.id}-base`, manifest_id: item.id, question_set: "base20", fallback_src: item.src, src: variants[selectedIndex], selected_variant_index: selectedIndex };
  });

  const selectedByManifestId = new Map(firstPass.map((item) => [item.manifest_id, item.selected_variant_index]));
  const extraPass = extraStyles.map((item) => {
    const variants = item.variants?.length ? item.variants : [item.src];
    const firstIndex = selectedByManifestId.get(item.id) || 0;
    const offset = variants.length > 1 ? 1 + Math.floor(random() * (variants.length - 1)) : 0;
    const selectedIndex = (firstIndex + offset) % variants.length;
    return { ...item, id: `${item.id}-extra-${extraGroup.toLowerCase()}`, manifest_id: item.id, question_set: `extra10_${extraGroup.toLowerCase()}`, fallback_src: item.src, src: variants[selectedIndex], selected_variant_index: selectedIndex };
  });

  const questions = [...firstPass, ...extraPass];
  for (let index = questions.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [questions[index], questions[swapIndex]] = [questions[swapIndex], questions[index]];
  }
  return questions;
}
