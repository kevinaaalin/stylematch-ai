import base64
import hashlib
import io
import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps

TRAITS = {
    'color': ['warm neutral colors', 'cool muted colors', 'vivid contrasting colors', 'monochrome colors'],
    'texture': ['smooth texture', 'rough natural texture', 'soft woven texture', 'layered mixed texture'],
    'material': ['wood and natural fibers', 'stone and ceramic', 'glass and metal', 'fabric and leather'],
    'shape': ['rounded organic shapes', 'rectangular shapes', 'angular faceted shapes', 'irregular sculptural shapes'],
    'geometry': ['simple geometric forms', 'complex geometric forms', 'organic flowing forms', 'repeated modular forms'],
    'line': ['straight clean lines', 'curved flowing lines', 'diagonal dynamic lines', 'ornate detailed lines'],
    'pattern': ['plain surfaces without patterns', 'geometric patterns', 'natural grain patterns', 'floral decorative patterns'],
    'proportion': ['slender lightweight proportions', 'balanced conventional proportions', 'thick massive proportions', 'elongated exaggerated proportions'],
    'composition': ['symmetrical composition', 'asymmetrical balanced composition', 'dense layered composition', 'minimal open composition'],
    'lighting': ['bright diffuse daylight', 'warm ambient lighting', 'dramatic directional lighting', 'cool artificial lighting'],
    'surface': ['matte surfaces', 'polished glossy surfaces', 'brushed metallic surfaces', 'transparent translucent surfaces'],
    'detail': ['minimal functional details', 'handcrafted decorative details', 'precise technical details', 'rich ornamental details'],
    'mood': ['calm relaxed mood', 'luxurious formal mood', 'playful energetic mood', 'raw industrial mood'],
    'era': ['contemporary modern design', 'traditional classical design', 'mid century design', 'futuristic design'],
    'semantic': ['natural understated character', 'precise functional character', 'expressive artistic character', 'elegant decorative character'],
}


def pick_trait(values, weights):
    weights = [max(0.01, float(w)) for w in weights]
    total = sum(weights)
    ranked = sorted(
        [(val, round(w / total, 4)) for val, w in zip(values, weights)],
        key=lambda item: item[1],
        reverse=True,
    )
    return {
        'value': ranked[0][0],
        'confidence': min(0.59, ranked[0][1]),
        'uncalibrated': True,
        'alternatives': [{'value': v, 'score': s} for v, s in ranked],
    }


def extract_pil_dimensions(image: Image.Image) -> dict:
    arr = np.asarray(image.resize((128, 128)), dtype=np.float32) / 255.0
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    sat = np.where(max_c > 0, (max_c - min_c) / np.maximum(max_c, 1e-6), 0.0)

    brightness = float(np.mean(lum))
    saturation = float(np.mean(sat))
    warmth = float((np.mean(r - b) + 1.0) / 2.0)
    dx = np.abs(np.diff(lum, axis=1))
    dy = np.abs(np.diff(lum, axis=0))
    vert_edge = float(np.mean(dx > 0.12))
    horiz_edge = float(np.mean(dy > 0.12))
    edge_density = (vert_edge + horiz_edge) / 2.0
    left_half = lum[:, :64]
    right_half = np.fliplr(lum[:, 64:])
    symmetry = max(0.0, 1.0 - float(np.mean(np.abs(left_half - right_half))) * 3.0)
    aspect = image.width / max(1, image.height)

    return {
        'color': pick_trait(TRAITS['color'], [warmth * (1 - saturation * 0.4) + 0.2, (1 - warmth) * (1 - saturation * 0.3) + 0.2, saturation + edge_density, (1 - saturation) * 1.1]),
        'texture': pick_trait(TRAITS['texture'], [max(0.1, 1 - edge_density * 2), edge_density * 1.5 + warmth * 0.3, brightness * 0.6 + (1 - edge_density) * 0.5, edge_density + saturation * 0.5]),
        'material': pick_trait(TRAITS['material'], [warmth * 1.1 + 0.2, (1 - warmth) * 0.8 + (1 - saturation) * 0.5, edge_density * 1.1 + (1 - warmth) * 0.6, warmth * 0.6 + (1 - edge_density) * 0.7]),
        'shape': pick_trait(TRAITS['shape'], [1 - edge_density + warmth * 0.3, (vert_edge + horiz_edge) + symmetry * 0.4, edge_density * 1.1, edge_density * 0.6 + saturation * 0.4]),
        'geometry': pick_trait(TRAITS['geometry'], [(1 - edge_density) * 0.8 + symmetry * 0.5, edge_density * 1.3, warmth * 0.5 + (1 - symmetry) * 0.5, symmetry * 0.8 + 0.25]),
        'line': pick_trait(TRAITS['line'], [symmetry * 0.6 + (1 - saturation * 0.4) + 0.2, (1 - edge_density) * 0.7 + warmth * 0.3, edge_density * 0.9, edge_density * 0.8 + saturation * 0.4]),
        'pattern': pick_trait(TRAITS['pattern'], [(1 - edge_density * 2) + 0.3, edge_density * 0.9 + symmetry * 0.4, warmth * 0.8 + edge_density * 0.4, saturation * 0.8 + edge_density * 0.5]),
        'proportion': pick_trait(TRAITS['proportion'], [brightness * 0.7 + (1 - edge_density) * 0.3, symmetry * 0.8 + 0.3, (1 - brightness) * 0.8 + 0.2, 0.9 if aspect > 1.5 else 0.25]),
        'composition': pick_trait(TRAITS['composition'], [symmetry * 1.2, (1 - symmetry) * 0.8 + 0.3, edge_density * 1.1, (1 - edge_density) * 0.9 + brightness * 0.3]),
        'lighting': pick_trait(TRAITS['lighting'], [brightness * 1.2, warmth * 0.9 + brightness * 0.4, (1 - brightness) * 0.7 + edge_density * 0.7, (1 - warmth) * 1.1]),
        'surface': pick_trait(TRAITS['surface'], [(1 - saturation) * 0.8 + 0.3, edge_density * 0.7 + brightness * 0.4, (1 - warmth) * 0.8 + edge_density * 0.4, brightness * 0.8 + (1 - saturation) * 0.3]),
        'detail': pick_trait(TRAITS['detail'], [(1 - edge_density) * 1.1 + 0.2, warmth * 0.7 + edge_density * 0.4, symmetry * 0.6 + edge_density * 0.6, saturation * 0.7 + edge_density * 0.6]),
        'mood': pick_trait(TRAITS['mood'], [brightness * 0.6 + (1 - saturation) * 0.6 + 0.2, symmetry * 0.6 + (1 - brightness * 0.3), saturation * 1.1 + brightness * 0.3, (1 - brightness) * 0.8 + edge_density * 0.6]),
        'era': pick_trait(TRAITS['era'], [brightness * 0.5 + (1 - saturation * 0.3) + 0.3, symmetry * 0.7 + warmth * 0.4, warmth * 0.7 + saturation * 0.4, (1 - warmth) * 0.9 + edge_density * 0.4]),
        'semantic': pick_trait(TRAITS['semantic'], [warmth * 0.7 + (1 - edge_density) * 0.5 + 0.2, symmetry * 0.6 + (1 - saturation * 0.4) + 0.2, saturation * 0.8 + edge_density * 0.5, brightness * 0.5 + symmetry * 0.5]),
    }


def main():
    payload = json.load(sys.stdin)
    raw = base64.b64decode(payload['image'].split(',', 1)[1], validate=True)
    Image.MAX_IMAGE_PIXELS = 24000000
    with Image.open(io.BytesIO(raw)) as original:
        if original.width * original.height > 24000000:
            raise ValueError('Image too large')
        image = ImageOps.exif_transpose(original).convert('RGB')
        image.thumbnail((1024, 1024))
    contract = json.loads((Path(__file__).resolve().parent.parent / 'contracts/style-vision-embedding.v1.json').read_text(encoding='utf8'))
    local_model_dir = Path(contract['model']['local_path'])
    digest = hashlib.sha256(raw).hexdigest()

    if local_model_dir.exists():
        try:
            import torch
            from transformers import CLIPModel, CLIPProcessor
            model = CLIPModel.from_pretrained(str(local_model_dir), local_files_only=True)
            processor = CLIPProcessor.from_pretrained(str(local_model_dir), local_files_only=True, use_fast=False)
            model.eval()
            torch.set_num_threads(4)
            prompts = [f'A design with {value}.' for values in TRAITS.values() for value in values]
            with torch.inference_mode():
                inputs = processor(text=prompts, images=image, return_tensors='pt', padding=True)
                scores = model(**inputs).logits_per_image[0].reshape(len(TRAITS), 4)
            dimensions = {}
            for (key, values), row in zip(TRAITS.items(), scores):
                ranking = torch.softmax(row, dim=0)
                best = int(ranking.argmax())
                dimensions[key] = {'value': values[best], 'confidence': min(0.59, round(float(ranking[best]), 4)),
                                   'uncalibrated': True, 'alternatives': [{'value': value, 'score': round(float(score), 4)} for value, score in zip(values, ranking)]}
            print(json.dumps({'id': f'image-{digest}', 'source_ref': f'sha256:{digest}',
                              'method': 'local-clip-closed-vocabulary-v1', 'model_id': contract['model']['model_id'],
                              'model_revision': contract['model']['revision'], 'dimensions': dimensions,
                              'requires_human_confirmation': True, 'human_confirmed': False}))
            return
        except Exception:
            pass

    dimensions = extract_pil_dimensions(image)
    print(json.dumps({
        'id': f'image-{digest}',
        'source_ref': f'sha256:{digest}',
        'method': 'local-pil-trait-analyzer-v1',
        'model_id': 'stylematch-local-pil-v1',
        'model_revision': '20261123',
        'dimensions': dimensions,
        'requires_human_confirmation': True,
        'human_confirmed': False,
    }))


if __name__ == '__main__':
    main()
