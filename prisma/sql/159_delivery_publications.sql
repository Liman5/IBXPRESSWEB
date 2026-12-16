begin;
alter table public.delivery_network_settings add column slides jsonb;
create table public.delivery_rules(
 id uuid primary key default gen_random_uuid(),
 topic text not null, version integer not null check(version>0), unique(topic,version),
 title text not null, body text not null,
 required boolean not null default false, effective_at timestamptz,
 state text not null default 'draft' check(state in ('draft','published','archived')),
 published_at timestamptz, archived_at timestamptz,
 check(state<>'published' or (effective_at is not null and published_at is not null)));
create table public.delivery_rule_receipts(
 user_id uuid references public.profiles(id), rule_id uuid references public.delivery_rules(id),
 accepted_at timestamptz not null default now(), primary key(user_id,rule_id));
alter table public.delivery_rules enable row level security;
alter table public.delivery_rule_receipts enable row level security;
revoke all on public.delivery_rules, public.delivery_rule_receipts from public,anon,authenticated;
grant select,insert,update on public.delivery_rules to service_role;
grant select,insert on public.delivery_rule_receipts to service_role;
create view public.delivery_current_rules with (security_invoker=true) as
 select * from (
   select distinct on(topic) * from public.delivery_rules
   where published_at is not null and effective_at<=now() order by topic,version desc
 ) current_version where state='published';
revoke all on public.delivery_current_rules from public,anon,authenticated;
grant select on public.delivery_current_rules to service_role;

-- Projets Togo. Validation éditoriale et juridique avant toute publication.
insert into public.delivery_rules(topic,version,title,body) values
('01',1,'Conditions générales de l’espace livreur',$doc$Inscription et vérification
Utilisez votre propre compte. Fournissez des informations exactes, une photo récente, les justificatifs requis et les caractéristiques réelles du véhicule. L’accès aux missions dépend de la validation du dossier et des autorisations du niveau. Le nom affiché ne modifie pas votre identité vérifiée. Signalez tout changement légal à l’assistance.

Organisation de votre activité
Dans le cadre juridique applicable au Togo, le livreur indépendant organise sa disponibilité et choisit les propositions qu’il accepte. Vérifiez la charge, le trajet et les engagements en cours. Refusez une course incompatible. La pause bloque la recherche sans mettre fin aux courses acceptées. Ne partagez ni accès ni mission avec un tiers.

Engagements et fin d’activité
Respectez les étapes convenues et prévenez sans délai en cas de difficulté. Consultez Gains et Wallet IBX pour les rémunérations et retraits. Pour fermer le compte, contactez l’assistance et organisez la restitution des colis. En cas de suspension, demandez les motifs et présentez vos observations depuis le centre d’assistance.$doc$),
('02',1,'Code de conduite professionnel',$doc$Relations professionnelles
Soyez ponctuel, courtois et précis dans vos échanges. Prévenez en cas de retard. Utilisez les coordonnées seulement pour la livraison. Toute intimidation, discrimination, sollicitation privée, fraude ou demande de paiement non autorisée est interdite.

Circulation et colis
Respectez le code de la route et les consignes locales. Portez un casque adapté à moto et les équipements nécessaires. Vérifiez le véhicule, arrimez les colis et arrêtez-vous en sécurité avant de manipuler le téléphone. Protégez le contenu, respectez les codes de collecte et de remise et ne confirmez jamais une étape fictive.$doc$),
('03',1,'Collecte et livraison',$doc$Au départ
Comparez le colis, sa référence, son état et sa destination avec la mission. Signalez une anomalie ou un emballage ouvert avant toute prise en charge. Utilisez le code de collecte uniquement avec le vendeur concerné. Attendez la confirmation du serveur.

Transport et remise
Gardez les colis distincts, à l’abri et sous surveillance. Vérifiez le destinataire, effectuez la remise puis validez avec le code prévu. Une photo justifie une étape ou une anomalie. Cadrez le colis sans visage, document personnel ni code visible.

Absence ou adresse incorrecte
Contactez le destinataire par le canal autorisé. Si la remise reste impossible, signalez l’échec et demandez à l’assistance la destination de retour. N’abandonnez pas le colis. Conservez une preuve de restitution et attendez la clôture réelle.$doc$),
('04',1,'Incidents, pertes et vols',$doc$Priorité à votre sécurité
En cas d’accident, vol ou menace, mettez-vous à l’abri et sollicitez les secours ou autorités compétentes. Évitez toute confrontation. En cas de panne, arrêtez le véhicule et protégez le colis si cela ne vous expose pas. Prévenez IBXpress dès que possible.

Signalement
Pour une perte, un dommage, une tentative d’arnaque, une fausse confirmation, un litige avec le client ou le vendeur ou une impossibilité de terminer, ouvrez Incident dans la mission ou le centre d’assistance du profil. Indiquez la référence, l’heure, les faits, les échanges utiles et les mesures prises. Ajoutez les photos pertinentes. Ne transmettez jamais un code secret à un interlocuteur qui vous le demande.

Examen
Chaque partie doit pouvoir expliquer les faits et produire ses preuves. La décision motivée tient compte des circonstances, du contrat et du droit applicable. Aucun incident n’entraîne à lui seul une responsabilité financière automatique. Pour contester, adressez la référence et vos observations à l’assistance.$doc$),
('05',1,'Confidentialité et localisation',$doc$Suivi de mission
La position précise sert à contrôler le départ, suivre le trajet et signaler l’approche. Le téléphone peut demander une mesure ponctuelle à l’acceptation. Le service de mission fonctionne pendant les courses actives, même écran verrouillé ou dans une autre application si le système l’autorise. Il s’arrête à la clôture de la dernière mission. Les déplacements privés hors mission ne sont pas suivis.

Destinataires et preuves
Chaque vendeur et chaque client ne voit que la position arrondie autorisée pour sa propre livraison, le client à partir de la prise en charge. Les intervenants habilités peuvent vérifier un incident. Les justificatifs et preuves sont réservés aux accès autorisés. Les données sont conservées pour le suivi, les contrôles nécessaires, les litiges et les obligations applicables.

Vos demandes
Depuis le centre d’assistance, demandez les informations relatives à vos données, leur accès, leur rectification et, lorsque applicable, leur effacement ou votre opposition. Vous pouvez modifier les autorisations dans les réglages du téléphone. Si le suivi est interrompu en mission, signalez-le et organisez une solution sécurisée.$doc$),
('06',1,'Rémunération, contestations et sanctions',$doc$Gains et retraits
Vérifiez le gain proposé avant acceptation. La collecte seule ne déclenche aucun gain. Après confirmation de livraison, la rémunération est inscrite au compte livreur puis mise à disposition selon les contrôles configurés. Un gain en attente ne peut pas être retiré. Consultez le disponible dans Wallet IBX et utilisez uniquement les modes de retrait proposés. Signalez toute anomalie avec la référence de mission.

Paiements
Le vendeur ne règle pas directement le livreur indépendant du réseau. Les règles de l’équipe propre du vendeur restent distinctes. Ne demandez aucun supplément. Respectez uniquement les instructions d’encaissement explicites de la mission. L’accès aux propositions et aux recommandations est gratuit.

Examen et recours
En cas d’anomalie, une retenue motivée ou une suspension peut être examinée conformément aux conditions applicables. Toute mesure doit être proportionnée, justifiée et contestable. Présentez votre version et vos preuves à l’assistance. Aucune pénalité financière automatique n’est créée par ce règlement.$doc$);
commit;