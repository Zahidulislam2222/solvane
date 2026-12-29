import { money } from '../shared/naming'
import type { PublicRules } from '../shared/live'
import type { Language } from './names'

const cash = (language: Language, cents: number) => money(language, cents).replace(/[.,]00/, '')

/** How the shop works, for the AI guide. The numbers are the owner's current ones. */
export const GUIDE_FACTS: Record<Language, (rules: PublicRules) => string> = {
  en: ({ offer, delivery: d, returnDays, open }) => `How the shop works:
- Solvane is an independent project, not a business. Payments are tests: no money is taken and nothing is shipped. The products are illustrative; none was tested, also not for UV.
- Prices are in Canadian dollars, before tax. GST 5% and QST 9.975% are added at checkout.
- ${offer.on ? `Offer: any two sunglasses together cost ${cash('en', offer.price)}. Goggles do not count in it.` : 'There is no offer right now.'}
- Pickup is free. Delivery is only offered in Quebec: ${cash('en', d.fees.montreal!)} on the island of Montreal, ${cash('en', d.fees.near!)} around Montreal, ${cash('en', d.fees.quebec!)} in the rest of Quebec, free from ${cash('en', d.freeFrom)}. Other provinces and countries are not served.
- Every product can be turned in 3D on its page with "View in 3D". Photos show the same product.
- To check the size, measure the total width of a pair you own in millimetres and type it into "Compare with a pair you own" on the product page.
- Lens categories: 1 is light, for flat light; 2 is medium, for mixed light; 3 is dark, for bright light. Darkness says nothing about UV.
- ${open ? 'The shop takes orders now.' : 'The shop takes no orders right now.'} An account is optional: it keeps orders, address and saved products. The password and the email address can be changed there.
- An order can be cancelled on its page until it is prepared. ${returnDays ? `Something can be sent back within ${returnDays} days after it was handed over: ask for it on the order page.` : 'Returns are not offered right now.'}
- There are no prescription lenses. Contact: the form on the help page. A person answers.`,
  fr: ({ offer, delivery: d, returnDays, open }) => `Fonctionnement de la boutique :
- Solvane est un projet indépendant, pas une entreprise. Les paiements sont des essais : aucun montant n’est prélevé et rien n’est expédié. Les produits sont illustratifs ; aucun n’a été testé, pas non plus pour les UV.
- Les prix sont en dollars canadiens, avant taxes. La TPS (5 %) et la TVQ (9,975 %) s’ajoutent au paiement.
- ${offer.on ? `Offre : deux lunettes de soleil au choix coûtent ${cash('fr', offer.price)} ensemble. Les lunettes de neige n’en font pas partie.` : 'Il n’y a pas d’offre en ce moment.'}
- Le retrait est gratuit. La livraison est offerte seulement au Québec : ${cash('fr', d.fees.montreal!)} sur l’île de Montréal, ${cash('fr', d.fees.near!)} autour de Montréal, ${cash('fr', d.fees.quebec!)} ailleurs au Québec, gratuite à partir de ${cash('fr', d.freeFrom)}. Les autres provinces et pays ne sont pas desservis.
- Chaque produit peut être tourné en 3D sur sa page avec « Voir en 3D ». Les photos montrent le même produit.
- Pour vérifier la taille, mesurez en millimètres la largeur totale d’une paire que vous avez et inscrivez-la dans « Comparer avec une paire à vous » sur la page du produit.
- Catégories de verres : 1 est clair, pour la lumière plate ; 2 est moyen, pour la lumière changeante ; 3 est foncé, pour le grand soleil. La teinte ne dit rien sur les UV.
- ${open ? 'La boutique prend les commandes en ce moment.' : 'La boutique ne prend pas de commandes en ce moment.'} Le compte est facultatif : il garde les commandes, l’adresse et les produits enregistrés. On peut y changer le mot de passe et l’adresse courriel.
- Une commande peut être annulée sur sa page tant qu’elle n’est pas préparée. ${returnDays ? `Un article peut être retourné dans les ${returnDays} jours suivant la remise : la demande se fait sur la page de la commande.` : 'Les retours ne sont pas offerts en ce moment.'}
- Il n’y a pas de verres correcteurs. Contact : le formulaire de la page d’aide. Une personne répond.`,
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
