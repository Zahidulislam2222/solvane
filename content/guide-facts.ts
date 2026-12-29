import type { Language } from './names'

/** How the shop works, for the AI guide. Numbers come from config/shop.json and are checked by a test. */
export const GUIDE_FACTS: Record<Language, string> = {
  en: `How the shop works:
- Solvane is an independent project, not a business. Payments are tests: no money is taken and nothing is shipped. The products are illustrative; none was tested, also not for UV.
- Prices are in Canadian dollars, before tax. GST 5% and QST 9.975% are added at checkout.
- Offer: any two sunglasses together cost $239. Goggles do not count in it.
- Pickup is free. Delivery is only offered in Quebec: $7 on the island of Montreal, $11 around Montreal, $16 in the rest of Quebec, free from $300. Other provinces and countries are not served.
- Every product can be turned in 3D on its page with "View in 3D". Photos show the same product.
- To check the size, measure the total width of a pair you own in millimetres and type it into "Compare with a pair you own" on the product page.
- Lens categories: 1 is light, for flat light; 2 is medium, for mixed light; 3 is dark, for bright light. Darkness says nothing about UV.
- There are no accounts, no returns and no prescription lenses. Contact: the address on the privacy page.`,
  fr: `Fonctionnement de la boutique :
- Solvane est un projet indépendant, pas une entreprise. Les paiements sont des essais : aucun montant n’est prélevé et rien n’est expédié. Les produits sont illustratifs ; aucun n’a été testé, pas non plus pour les UV.
- Les prix sont en dollars canadiens, avant taxes. La TPS (5 %) et la TVQ (9,975 %) s’ajoutent au paiement.
- Offre : deux lunettes de soleil au choix coûtent 239 $ ensemble. Les lunettes de neige n’en font pas partie.
- Le retrait est gratuit. La livraison est offerte seulement au Québec : 7 $ sur l’île de Montréal, 11 $ autour de Montréal, 16 $ ailleurs au Québec, gratuite à partir de 300 $. Les autres provinces et pays ne sont pas desservis.
- Chaque produit peut être tourné en 3D sur sa page avec « Voir en 3D ». Les photos montrent le même produit.
- Pour vérifier la taille, mesurez en millimètres la largeur totale d’une paire que vous avez et inscrivez-la dans « Comparer avec une paire à vous » sur la page du produit.
- Catégories de verres : 1 est clair, pour la lumière plate ; 2 est moyen, pour la lumière changeante ; 3 est foncé, pour le grand soleil. La teinte ne dit rien sur les UV.
- Il n’y a pas de compte, pas de retour et pas de verres correcteurs. Contact : l’adresse sur la page de confidentialité.`,
}

/** The only thing the guide ever says about UV, safety or standards. */
export const UNTESTED: Record<Language, string> = {
  en: 'None of our products was tested, also not for UV or safety, so I can promise nothing about that. How dark a lens is says nothing about UV. For tested glasses, please ask an optometrist. I can help with size, light, price or delivery.',
  fr: 'Aucun de nos produits n’a été testé, pas non plus pour les UV ou la sécurité. Je ne peux donc rien promettre à ce sujet. La teinte d’un verre ne dit rien sur les UV. Pour des lunettes testées, demandez à un optométriste. Je peux vous aider pour la taille, la lumière, le prix ou la livraison.',
}
/** The short form, after an answer about something else. */
export const UNTESTED_NOTE: Record<Language, string> = {
  en: 'Nothing here was tested, so I can promise nothing about UV or safety.',
  fr: 'Rien ici n’a été testé : je ne peux rien promettre au sujet des UV ou de la sécurité.',
}
