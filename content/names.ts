import type { FinishId, LensId, ProductId } from '../shared/catalogue'

/** Product, colour and lens names in both languages. Facts (sizes, light, price) live in catalogue/. */
export type Language = 'en' | 'fr'
type Names = {
  product: Record<ProductId, { name: string; kind: string; line: string; about: string }>
  lens: Record<LensId, { name: string; tint: string }>
  choice: Record<string, string>
  finish: Partial<Record<FinishId, string>>
  part: Record<'lens' | 'frame' | 'strap', string>
}

const en: Names = {
  product: {
    brant: { name: 'Brant', kind: 'Square sunglasses', line: 'A solid square frame with small metal rivets.', about: 'The widest of our sunglasses. The top edge is a little thicker than the bottom, so the frame reads as one clear line across the brow.' },
    tern: { name: 'Tern', kind: 'Double-bridge sunglasses', line: 'Thin wire, large lenses, a bar across the top.', about: 'The lenses drop low on the cheek, which keeps out more light from below. Clear pads hold the frame on the nose.' },
    fulmar: { name: 'Fulmar', kind: 'Snow goggles, built by you', line: 'You choose the lens, the frame and the strap.', about: 'A tall, curved lens with a wide view to the sides. The frame is deep enough for most glasses worn underneath. Vents run along the top edge.' },
    wren: { name: 'Wren', kind: 'Round sunglasses', line: 'Almost round, very light, with an arched bridge.', about: 'The narrowest frame in the shop. The arched bridge sits a little above the nose, and clear pads carry the weight.' },
    plover: { name: 'Plover', kind: 'Cat-eye sunglasses', line: 'Outer corners that lift, in glossy colours.', about: 'The upper corners rise past the side arms. The lenses fade from dark at the top to light at the bottom.' },
    merlin: { name: 'Merlin', kind: 'Snow goggles', line: 'A smaller goggle with a thick, soft-edged frame.', about: 'Made for narrower faces. The lens curves only from side to side. There is no room for glasses underneath.' },
  },
  lens: {
    grey: { name: 'Grey', tint: 'even grey' },
    'brown-fade': { name: 'Brown fade', tint: 'dark brown to light brown' },
    'smoke-fade': { name: 'Smoke fade', tint: 'dark smoke to light smoke' },
    green: { name: 'Green', tint: 'even dark green' },
    'blue-mirror': { name: 'Blue mirror', tint: 'blue mirror' },
    ember: { name: 'Ember', tint: 'red and orange mirror' },
    glacier: { name: 'Glacier', tint: 'blue mirror' },
    moss: { name: 'Moss', tint: 'green mirror' },
    dawn: { name: 'Dawn', tint: 'pink mirror' },
    gold: { name: 'Gold', tint: 'gold mirror' },
  },
  choice: {
    'brant-tortoise': 'Tortoise, brown fade', 'brant-ink': 'Ink, grey', 'brant-fog': 'Fog, green',
    'tern-gold': 'Gold, green', 'tern-gunmetal': 'Gunmetal, blue mirror',
    'wren-silver': 'Silver, grey', 'wren-gold': 'Gold, brown fade',
    'plover-wine': 'Wine, smoke fade', 'plover-sage': 'Sage, brown fade', 'plover-ink': 'Ink, grey',
    'merlin-ink': 'Ink, gold mirror', 'merlin-chalk': 'Chalk, pink mirror',
  },
  finish: {
    'matte-chalk': 'Chalk', 'matte-ink': 'Ink', 'matte-pine': 'Pine',
    'strap-ink': 'Ink', 'strap-chalk': 'Chalk', 'strap-ochre': 'Ochre', 'strap-brick': 'Brick',
  },
  part: { lens: 'Lens', frame: 'Frame', strap: 'Strap' },
}

const fr: Names = {
  product: {
    brant: { name: 'Brant', kind: 'Lunettes de soleil carrées', line: 'Une monture carrée et solide, avec de petits rivets en métal.', about: 'La plus large de nos lunettes de soleil. Le haut est un peu plus épais que le bas : la monture dessine une seule ligne nette au niveau des sourcils.' },
    tern: { name: 'Tern', kind: 'Lunettes de soleil à double pont', line: 'Un fil fin, de grands verres, une barre en haut.', about: 'Les verres descendent bas sur la joue et arrêtent mieux la lumière qui vient d’en bas. Des plaquettes transparentes tiennent la monture sur le nez.' },
    fulmar: { name: 'Fulmar', kind: 'Lunettes de neige, à composer', line: 'Vous choisissez l’écran, la monture et la sangle.', about: 'Un écran haut et courbé, avec une vue large sur les côtés. La monture est assez profonde pour la plupart des lunettes portées dessous. Des aérations longent le bord supérieur.' },
    wren: { name: 'Wren', kind: 'Lunettes de soleil rondes', line: 'Presque rondes, très légères, avec un pont arqué.', about: 'La monture la plus étroite de la boutique. Le pont arqué passe un peu au-dessus du nez, et des plaquettes transparentes portent le poids.' },
    plover: { name: 'Plover', kind: 'Lunettes de soleil papillon', line: 'Des coins qui remontent, dans des couleurs brillantes.', about: 'Les coins supérieurs dépassent les branches. Les verres passent du foncé en haut au clair en bas.' },
    merlin: { name: 'Merlin', kind: 'Lunettes de neige', line: 'Un modèle plus petit, à la monture épaisse et arrondie.', about: 'Pour les visages plus étroits. L’écran est courbé seulement d’un côté à l’autre. Il n’y a pas de place pour des lunettes dessous.' },
  },
  lens: {
    grey: { name: 'Gris', tint: 'gris uni' },
    'brown-fade': { name: 'Brun dégradé', tint: 'brun foncé à brun clair' },
    'smoke-fade': { name: 'Fumé dégradé', tint: 'fumé foncé à fumé clair' },
    green: { name: 'Vert', tint: 'vert foncé uni' },
    'blue-mirror': { name: 'Miroir bleu', tint: 'miroir bleu' },
    ember: { name: 'Braise', tint: 'miroir rouge et orange' },
    glacier: { name: 'Glacier', tint: 'miroir bleu' },
    moss: { name: 'Mousse', tint: 'miroir vert' },
    dawn: { name: 'Aube', tint: 'miroir rose' },
    gold: { name: 'Or', tint: 'miroir doré' },
  },
  choice: {
    'brant-tortoise': 'Écaille, brun dégradé', 'brant-ink': 'Encre, gris', 'brant-fog': 'Brume, vert',
    'tern-gold': 'Or, vert', 'tern-gunmetal': 'Acier foncé, miroir bleu',
    'wren-silver': 'Argent, gris', 'wren-gold': 'Or, brun dégradé',
    'plover-wine': 'Vin, fumé dégradé', 'plover-sage': 'Sauge, brun dégradé', 'plover-ink': 'Encre, gris',
    'merlin-ink': 'Encre, miroir doré', 'merlin-chalk': 'Craie, miroir rose',
  },
  finish: {
    'matte-chalk': 'Craie', 'matte-ink': 'Encre', 'matte-pine': 'Pin',
    'strap-ink': 'Encre', 'strap-chalk': 'Craie', 'strap-ochre': 'Ocre', 'strap-brick': 'Brique',
  },
  part: { lens: 'Écran', frame: 'Monture', strap: 'Sangle' },
}

export const NAMES: Record<Language, Names> = { en, fr }
