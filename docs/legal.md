# Law and privacy

Written for clients and developers. Sources were checked on 31 December 2026. This page describes engineering and responsibilities. It is not legal advice, and no certification or legal approval is claimed.

**Where it stands:** Solvane is an independent project. Payments are tests, no money is taken and nothing is shipped, so no real sale is meant to come about. The shop is built the way a Quebec shop would need it, and this page says what is in place and what is still missing before real sales. A lawyer in the country of sale has to confirm the list.

## Which rules matter

### Quebec and Canada

| Rule | What it asks for | In place now | Before real sales |
|---|---|---|---|
| Quebec privacy act for businesses, [P-39.1](https://www.legisquebec.gouv.qc.ca/en/document/cs/p-39.1), changed by Law 25 ([overview of the regulator](https://www.cai.gouv.qc.ca/protection-renseignements-personnels/sujets-et-domaines-dinteret/principaux-changements-loi-25)) | a named person in charge, a clear privacy policy, an assessment before personal data leaves Quebec, a register of incidents, access and deletion, data in a common format | privacy page in both languages with the responsible person and a contact; copy of all data and deletion in the account and in the panel; short storage; no tracking | written assessment for new systems and for data outside Quebec (Cloudflare, Stripe, Resend and Anthropic); contracts with these companies; incident register, kept at least [five years](https://www.cai.gouv.qc.ca/protection-renseignements-personnels/information-entreprises-privees/incidents-confidentialite-mesures-securite-entreprises) |
| Canada's privacy act [PIPEDA](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/pipeda_brief/) | applies when personal data crosses a provincial or national border in business | same controls | breach reporting procedure |
| Quebec Consumer Protection Act, [distance contracts, sections 54.1 to 54.16](https://www.legisquebec.gouv.qc.ca/en/document/cs/p-40.1) | seller's identity and all costs before the order, a chance to correct mistakes, a copy of the contract within 15 days, refund within 15 days after cancellation | total with fee and both taxes before payment; cart can be corrected until the last step; order page and email at once; cancellation and returns on the order page | company name, street address and phone number of the seller; full contract text in the email |
| Prices that can really be paid, [Competition Act](https://competition-bureau.canada.ca/en/guide-2022-amendments-competition-act) | no fixed extra charge that appears only at the end | delivery fees and the free limit are shown at checkout and on the help page; there are no other fees; taxes are named | - |
| French language, [Charter](https://www.oqlf.gouv.qc.ca/francisation/droits_linguistiques/droits/produits-information-services-en-francais.html) and [standard contracts](https://www.oqlf.gouv.qc.ca/francisation/entreprises/contrats-adhesion.html) | website, invoices and standard contracts in French, at least as good as in English | every page of the shop and every customer email exists in both languages; a missing French text fails the checks | a French-speaking person reads all texts; French version of the contract first; labels and instructions of real products in French |
| Sales tax, [Revenu Québec](https://www.revenuquebec.ca/en/businesses/consumption-taxes/gsthst-and-qst/registering-for-the-gst-and-qst/) | registration when sales pass 30,000 dollars in four quarters | GST 5% and QST 9.975% on products and delivery, rounded to the cent, with tests; file for bookkeeping | registration numbers on the invoice; other provinces need other taxes, so delivery is limited to Quebec |
| Anti-spam law, [CRTC](https://crtc.gc.ca/eng/com500/faq500.htm) | consent, identity and a way to unsubscribe for commercial messages | only emails about an order, an account, a message or a request of the person; no newsletter | consent and unsubscribe before any marketing email |
| [Consumer Product Safety Act](https://www.canada.ca/en/health-canada/services/consumer-product-safety/legislation-guidelines/acts-regulations/canada-consumer-product-safety-act/industry/guide-mandatory-reporting-section-14.html) | report a product incident within 2 days, details within 10 days | - | procedure and supplier papers; ask Health Canada how non-prescription sunglasses and goggles are classified, which was not found on its public pages |

### Selling to other countries later

| Rule | When it matters | What it would mean |
|---|---|---|
| EU GDPR ([text](https://eur-lex.europa.eu/eli/reg/2016/679/oj), [who is covered](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_3_2018_territorial_scope_after_public_consultation_en_1.pdf)) | the shop aims at people in the EU | legal basis for each use, contracts with processors, transfer terms, representative, breach procedure. The controls above already cover access, deletion and short storage |
| EU rules for protective equipment, [Regulation 2016/425](https://eur-lex.europa.eu/eli/reg/2016/425/oj) | sunglasses and ski goggles sold in the EU; the Commission's [guidelines](https://webgate.ec.europa.eu/circabc-ewpp/d/d/workspace/SpacesStore/c4514c5d-9091-4d2c-8bda-ee0241eaa943/download) put both in category I | technical file, declaration of conformity and CE mark by the manufacturer |
| EU product safety, [Regulation 2023/988](https://eur-lex.europa.eu/eli/reg/2023/988/oj/eng) | consumer products offered online in the EU | manufacturer and a responsible person in the EU, named in the offer |
| EU [distance selling](https://europa.eu/youreurope/business/selling-in-eu/selling-goods-services/ecommerce-distance-selling/index_en.htm) and [withdrawal function](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32023L2673) | consumers in the EU, the function since 19 June 2026 | 14 days to withdraw, and a clearly named button for it on the site |
| EU [Accessibility Act](https://eur-lex.europa.eu/eli/dir/2019/882/oj/eng) | online shops since 28 June 2025; very small service companies are exempt | accessible shop; this one is built towards WCAG 2.2 AA |
| US, [FDA guidance on sunglasses](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/guidance-document-nonprescription-sunglasses-guidance-industry) | non-prescription sunglasses in the US are class I medical devices | impact-resistant lenses with test records (21 CFR 801.410), labelling |

### Everywhere

| Rule | In place now | Before real sales |
|---|---|---|
| Card rules, PCI DSS ([Stripe's guide](https://stripe.com/guides/pci-compliance)) | card numbers are typed on Stripe's page and never reach the shop; the shop refuses a live key | yearly self-assessment, normally the short form SAQ A for this kind of payment page |
| People must know that they talk to an AI, [EU AI Act, Article 50](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50), since August 2026 | the guide says so before the first question and names the company that gets the question | - |
| Accessibility, [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | target AA, automatic checks on every page, keyboard tests on the main controls | check with a screen reader and an outside audit |

## What is stored, and for how long

| What | Why | Deleted |
|---|---|---|
| Order: products, prices, name, email, address, phone if given, payment numbers | to handle the order | 30 days after the order |
| Note about a payment that did not match its order | a person has to look at it | after 60 days |
| Account: name, email, address, saved products, devices | optional, wanted by the customer | by the customer at any time, or 365 days after the last sign-in |
| Messages | to answer | 180 days after the last one |
| Review, with a fingerprint of the email address | shown on the product page | with the product, or on request |
| "Tell me when it is back" | one email | after that email, at most 180 days |
| Who in the team changed what | to explain a change | after 180 days. Corrections of stock and saved versions of the shop's rules stay, but the name in them is removed after 180 days |
| Copies of the database | against loss | Cloudflare's own after 7 days; an own copy, once in use, after 4 weeks |
| Sign-in attempts, as a keyed fingerprint | against guessing | after about a day |
| Questions to the AI guide | - | not stored by the shop. Anthropic [deletes them within 30 days](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data), longer if they break its rules, and [may not train models](https://www.anthropic.com/legal/commercial-terms) with them |

There is one cookie, only after signing in. There are no analytics and no advertising. Nothing loads from another company until the visitor goes to the payment page or asks the AI guide. The words for visitors are on the [privacy page](https://solvane.zahidul-islam.com/en/privacy).

A shop with real sales has to keep its invoices for years. The 30 days are right for test payments and must become a separate, longer rule for bookkeeping data.

## Rights and how they work here

| A person asks to | What happens |
|---|---|
| see or receive their data | "Download my data" in the account; for a guest, the team answers from the panel |
| correct it | in the account; for an order until it is sent, the team corrects it |
| delete it | "Delete the account" removes the account, saved products, conversations and stock alerts at once. Orders stay until their 30 days are over, and reviews stay until the person asks. An owner can also erase a person or a guest from the panel, orders and reviews included; an order that is still being handled is finished first |
| complain | in Quebec at the [Commission d'accès à l'information](https://www.cai.gouv.qc.ca) |

## Companies that process data

| Company | For what | What it receives |
|---|---|---|
| Cloudflare | site, server, database | everything the shop stores, and the visitor's internet address |
| Stripe | payment, test mode | what is typed on its page, order number, products, delivery, taxes, language, and the address of the order page with its key |
| Resend | emails | address and text of the email |
| Anthropic | AI guide | the question and up to three earlier ones, no name and no address |

## If data is lost or seen by a stranger

1. Stop the cause: close the access, change the keys, keep the evidence.
2. Find out what, whose and since when, from the activity list and the server log.
3. In Quebec, tell the regulator and the people concerned when serious harm is possible, and write every incident into the register. In the EU a company normally has 72 hours to tell its authority.
4. Write down the cause and the fix, and add a test that would have caught it.

## The products

The products are illustrative and were made only as 3D models. Nobody has worn or tested them. The shop makes no claim about UV, safety or standards; where a shop would write it, it says "Not tested". A test looks for some typical claims on the public pages, and a person has to read the rest. Real products need test reports before a single sentence about protection may appear.
