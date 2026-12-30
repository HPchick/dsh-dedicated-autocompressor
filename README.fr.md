# dsh-dedicated-autocompressor

[简体中文](./README.md) · [English](./README.en.md) · [Русский](./README.ru.md) · **Français**

Plugin de compression automatique du contexte pour DeepSeek Harness. Au fil d’une longue conversation, Flash et d’autres modèles perdent parfois de vue l’objectif de départ ou reviennent à des consignes que vous avez déjà corrigées. Le plugin résume les messages les plus anciens et vous laisse modifier le résumé. S’il manque un détail, vous pouvez demander au modèle de retrouver le passage d’origine. Que vous aimiez discuter, écrire ou mener un projet dans une seule fenêtre, vous passerez moins de temps à rappeler ce qui a déjà été dit.

[Installation](#installation) · [Utilisation](#utilisation) · [Réglages](#réglages) · [Modèles compatibles](#modèles-compatibles) · [Questions fréquentes](#questions-fréquentes)

## Fonctionnalités

- **Compression automatique.** Par défaut, la compression se déclenche à 258k tokens. Le plugin limite l’entrée à 384k tokens dans DSH et veille en priorité à laisser de la place pour la réponse du modèle. La compression n’interrompt jamais une réponse en cours.
- **Occupation de la fenêtre de contexte.** Pour DeepSeek Flash et V4 Pro, le compteur local a été réécrit à partir des vocabulaires et des règles de tokenisation officiels. L’indicateur de contexte intégré à DSH et sa vue détaillée affichent une estimation même si l’API ne renvoie aucune statistique. La commande `/ctx` indique la place qu’occupent les caractères chinois, le texte anglais, les instructions système et les outils.
- **Résumés modifiables.** Dépliez **Context summary** dans la conversation pour corriger le résumé. Vous pouvez aussi demander au modèle de relire les messages d’origine le temps d’une requête, avec une limite temporaire de 320k ou 370k tokens.
- **Recherche à la demande.** Avec `recall_context`, le modèle peut consulter les notes complémentaires et les messages d’origine de la conversation en cours. La rubrique **Summary history** permet de rechercher, de modifier ou de retirer des entrées. Chaque conversation possède son propre index.
- **Modèle de résumé au choix.** Vous pouvez confier la conversation à un modèle et la rédaction des résumés à un autre. Le choix du modèle de résumé et de son effort de raisonnement se fait dans les réglages.

## Installation

La version 0.1.0 est compatible uniquement avec DSH Web `>=0.4.0-rc.1 <0.5.0-0` et a été testée sur les versions RC1 et RC2. Pour installer l’une ou l’autre via npm, il vous faut Node.js `^24.22.3 || >=26.13.1`. Vérifiez vos versions avec `node --version` et `dsh --version`.

Si vous aviez installé l’ancien paquet `dsh-auto-compressor`, exécutez d’abord `dsh plugin --profile web remove dsh-auto-compressor` pour éviter de charger les deux versions à la fois.

### 1. Installer depuis npm ou un index de plugins

Sous DSH 0.4, la commande ci-dessous permet d’installer la version 0.1.0 ou de passer à cette version. Si vous utilisez encore DSH 0.3 (à partir de `0.3.0-rc.4`), indiquez plutôt `dsh-dedicated-autocompressor@0.1.0-beta.2`.

```sh
dsh plugin --profile web add dsh-dedicated-autocompressor@0.1.0
```

Vous pouvez aussi activer **Index de plugins personnalisés** dans DSH. Ouvrez l’onglet **Découvrez** de la page des plugins, ajoutez l’adresse ci-dessous et recherchez **Auto Compressor**. Vérifiez la version avant de lancer l’installation.

```text
https://raw.githubusercontent.com/HPchick/dsh-dedicated-autocompressor/main/dsh-index.json
```

### 2. Installer la version 0.1.0 à partir du code source

Si vous disposez déjà du code source de la version `v0.1.0`, placez-vous à la racine du dépôt et commencez par `npm pack`.

```sh
git clone --branch v0.1.0 --depth 1 https://github.com/HPchick/dsh-dedicated-autocompressor.git
cd dsh-dedicated-autocompressor
npm pack
dsh plugin --profile web add ./dsh-dedicated-autocompressor-0.1.0.tgz
```

### Vérifier l’installation

Redémarrez DSH Web et ouvrez **Automatic context compression** dans les réglages. Les libellés du plugin sont donnés ici en anglais. Choisissez un modèle de conversation et saisissez `/ctx` dans la conversation. Cette commande affiche pour l’instant ses résultats en chinois.

Si vous avez installé le plugin via npm, enregistrez vos réglages puis cliquez sur **Check for updates** en bas à droite. DSH installera automatiquement la dernière version stable compatible. Redémarrez DSH Web si vous y êtes invité.

- **离线分词** (tokenisation locale) indique que vous disposez du compteur du plugin, de la réduction des sorties d’outils et de la relecture ponctuelle des messages d’origine.
- **仅自动压缩** (compression automatique uniquement) indique que le plugin se fie au compteur de DSH pour décider quand compresser le contexte. Pour ajouter un outil de tokenisation local, consultez [Modèles compatibles](#modèles-compatibles).

## Utilisation

Discutez ou lancez vos tâches comme d’habitude. Pour voir la compression à l’œuvre plus rapidement, réglez **When to compress** sur 64k. Une fois le seuil atteint, si raccourcir les longues sorties d’outils libère assez de place, le plugin ne produit pas de nouveau résumé cette fois-ci.

### Consulter et modifier le résumé principal

Après la compression, un volet replié intitulé **Context summary** apparaît dans la conversation. Ouvrez-le pour voir ce que le modèle recevra lors des prochaines requêtes. Le nombre de tokens à côté du titre correspond au volume d’historique qui vient d’être compressé.

Si le résumé contient une erreur ou omet un détail, attendez la fin de la réponse, cliquez sur **Edit summary**, apportez vos corrections et enregistrez-les. Les requêtes suivantes utiliseront le résumé corrigé.

| Objectif | Action | Résultat |
| --- | --- | --- |
| Corriger une consigne pour la suite de la conversation | Context summary → Edit summary | Le résumé principal en cours d’utilisation est mis à jour |
| Faire relire un passage à la prochaine requête | Context summary → Delete | Une copie du passage en lecture seule remplace le résumé le temps d’une requête, puis le résumé est rétabli |
| Ajouter un détail à retrouver plus tard | Summary history → Edit notes | Le titre et les notes complémentaires changent. Le résumé principal reste intact |
| Empêcher le modèle de retrouver le texte d’origine à partir d’une entrée précise | Summary history → Remove entry → Confirm removal | L’entrée disparaît de l’index. Le résumé principal et la conversation d’origine sont conservés |

> [!IMPORTANT]
> Dans la conversation, **Delete** programme une seule relecture. Les messages d’origine restent dans l’historique de DSH. Pour annuler la relecture, saisissez `/ctx cancel` avant d’envoyer votre prochain message.

### Commandes

| Commande | Fonction |
| --- | --- |
| `/ctx` | Affiche le modèle actuel, la méthode de comptage, le volume estimé de l’entrée et le seuil de compression pour ce tour. Si la tokenisation locale est disponible, la commande détaille aussi la consommation et la place restante. |
| `/ctx undo` | Programme pour la prochaine requête une relecture des messages à l’origine du dernier résumé encore valide. |
| `/ctx cancel` | Annule une relecture en attente. |

La relecture nécessite une tokenisation locale. Après `/ctx undo`, posez votre question sans changer de fournisseur ni de modèle. Les anciens appels d’outils apparaissent sous forme de citations et ne sont jamais exécutés à nouveau. Si le passage ne tient pas en entier dans la fenêtre, le plugin rétablit le résumé et conserve le message à envoyer. Essayez alors une recherche par mot-clé.

### Demander au modèle de retrouver un détail

En **Mode standard**, choisissez un modèle avec tokenisation locale et posez votre question en langage naturel. Si vous utilisez un mode personnalisé, celui-ci doit autoriser l’appel à `recall_context`.

> Utilise `recall_context` pour retrouver le passage où je t’ai parlé hier de mon petit déjeuner dans cette conversation. Qu’est-ce que j’avais mangé ? Cite mes propos mot pour mot.

Le modèle peut commencer par consulter la liste des entrées de cette conversation, puis chercher des mots-clés dans les notes complémentaires et les messages d’origine. Il peut lire les longs passages en plusieurs fois. C’est lui qui décide d’appeler l’outil et de lire ou non le passage jusqu’au bout.

Pour parcourir les entrées vous-même, ouvrez **Summary history** en haut à droite de la conversation et saisissez quelques mots du titre ou des notes. La recherche porte sur les titres et les notes complémentaires enregistrés. Pour retrouver une formulation exacte qui ne figure pas dans les notes, demandez au modèle de consulter les messages d’origine.

**Dans les versions RC1 et RC2 de DSH 0.4, le Mode discussion intégré ne donne au modèle accès qu’à la recherche sur le Web et à la récupération de pages web.** Vous pouvez toujours y gérer manuellement l’historique des résumés. Pour que le modèle puisse appeler `recall_context` de sa propre initiative, passez en Mode standard.

## Réglages

Dans les réglages, ouvrez **Automatic context compression**, choisissez les valeurs souhaitées et cliquez sur **Save**. Dans ce tableau, 1k correspond à 1 000 tokens.

| Réglage | Valeur par défaut | Choix possibles |
| --- | --- | --- |
| Modèle de résumé (Summary model) | DeepSeek V4 Pro | DeepSeek V4 Pro, DeepSeek Flash, modèle de la conversation (Conversation model) ou modèle d’un fournisseur précis dans la liste de DSH |
| Effort de raisonnement (Reasoning effort) | Élevé (High) | Le curseur propose les niveaux pris en charge par le modèle. **Follow conversation** indique que le réglage de la conversation s’applique. **Not adjustable** indique que le niveau est fixe. |
| Seuil de compression (When to compress) | 258k | 64k, 128k, 192k, 258k |
| Limite temporaire de relecture (Temporary limit for rereading) | 370k | 320k, 370k |
| Réduction des sorties d’outils (Tool output trimming) | 8 192 tokens | Désactivée (Off), 4 096, 8 192, 16 384 |

### Modèle de résumé

Cliquez sur le modèle de résumé actuel, puis sur le nom du modèle au-dessus du curseur. Les modèles sont regroupés par fournisseur. Une coche à droite indique la sélection actuelle. Si vous choisissez un modèle distinct pour les résumés, le curseur permet de régler son effort de raisonnement.

- Avec **Conversation model**, la compression reprend aussi l’effort de raisonnement de la conversation, y compris **Off**. Si aucun niveau n’est défini, le modèle utilise sa valeur par défaut.
- Pour les options intégrées **DeepSeek V4 Pro** et **DeepSeek Flash**, le plugin cherche le modèle chez le fournisseur actuel. S’il est indisponible, le plugin utilise le modèle de la conversation.
- Si vous choisissez un modèle dans la liste d’un fournisseur précis, **le plugin envoie à ce fournisseur l’historique des messages à résumer**. Si le modèle a été retiré ou n’est plus disponible, choisissez-en un autre.

> [!IMPORTANT]
> La création d’un résumé entraîne une requête supplémentaire au modèle, qui peut être facturée. La tokenisation s’effectue sur la machine qui héberge DSH. Le comptage des tokens ne nécessite aucun appel supplémentaire à l’API du modèle.

### Seuil de compression et sorties d’outils

La limite de 384k s’applique à l’entrée envoyée au modèle de la conversation. Si sa fenêtre de contexte est plus petite, c’est elle qui fixe la limite. En temps normal, le seuil de compression ne dépasse ni 80 % de cette fenêtre d’entrée ni la valeur que vous avez choisie.

| Fenêtre disponible du modèle | Seuil choisi | Seuil maximal en temps normal |
| --- | --- | --- |
| 128 000 | 258k | 102 400 |
| 256 000 | 258k | 204 800 |
| 1 000 000 | 258k | 258 000 |

L’entrée et la réponse doivent tenir ensemble dans la fenêtre de contexte réelle du modèle. Si la place vient à manquer, le plugin compresse d’abord les messages les plus anciens. Si cela ne suffit pas, il peut réduire la longueur maximale de la réponse pour cette requête lorsque le modèle dispose de la tokenisation locale. Consultez `/ctx` pour connaître le seuil effectif. Les limites de 320k et 370k ne s’appliquent qu’aux relectures ponctuelles.

Avec la tokenisation locale, le plugin commence par raccourcir les sorties d’outils trop longues en préservant autant que possible le début, la fin et les passages qui signalent des erreurs. S’il libère assez de place, il ne produit pas de résumé. La compression automatique reste active même si vous désactivez **Tool output trimming**.

### Combien de messages récents sont conservés ?

Le plugin fixe un budget en tokens. Le nombre de messages conservés varie donc selon leur longueur. Au premier passage, il cherche à conserver un volume de messages récents équivalant à environ 16 % du seuil de compression effectif.

| Seuil de compression | Volume que le plugin cherche à conserver |
| :--- | ---: |
| 64k | 10 240 tokens |
| 128k | 20 480 tokens |
| 192k | 30 720 tokens |
| 258k | 41 280 tokens |

Le volume réel dépend de la longueur de chaque message et de l’endroit où commencent et se terminent les appels d’outils. Si le premier passage ne libère pas assez de place, le second ne réserve plus ces 16 %. Votre nouveau message est conservé mot pour mot.

## Modèles compatibles

| Modèle ou configuration | Méthode de comptage | Fonctions disponibles |
| --- | --- | --- |
| DeepSeek Flash, DeepSeek V4 Pro | Vocabulaires fournis et gabarits de messages correspondants | Compression automatique, indicateur intégré à DSH, décompte détaillé, réduction des sorties d’outils, relecture ponctuelle et recherche à la demande |
| Modèles GPT reconnus, dont `gpt-4o`, modèles de la série o, dont `o3` et `o4-mini`, et modèles disposant d’un outil de tokenisation local compatible | Encodage tiktoken intégré ou fichier `tokenizer.json` local | Les mêmes fonctions, avec une estimation des tokens supplémentaires liés au format des messages, aux pièces jointes et aux autres données annexes |
| Aucun outil de tokenisation compatible ou échec du chargement | Compteur intégré à DSH | Compression automatique et statistiques de base |

Le plugin se fonde sur les identifiants de modèles utilisés par DSH. Les modèles `deepseek-flash`, `deepseek-v4.1-flash`, `deepseek-v4.1-flash-1214` et `deepseek-v4.1-flash-1017` partagent le vocabulaire de la version 1214 fourni avec le plugin. Le modèle `deepseek-v4-pro` a son propre vocabulaire.

<details>
<summary>Configurer la tokenisation locale pour un modèle personnalisé</summary>

Ouvrez **Advanced · Local tokenizers**. Si DSH s’exécute sur une machine distante, indiquez les chemins d’accès sur cette machine.

- **Local tokenizer directory** désigne le dossier contenant les fichiers de tokenisation des différents modèles. Laissez ce champ vide pour utiliser le dossier par défaut. Seuls les deux vocabulaires DeepSeek sont fournis. Pour les autres modèles qui nécessitent un fichier distinct, fournissez un fichier de tokenisation compatible.
- **Model tokenizer mappings (JSON)** permet d’associer les alias de modèles à des outils de tokenisation existants, à des noms d’encodage ou à des fichiers locaux. La valeur `false` désactive la tokenisation locale pour le modèle concerné.

```json
{
  "my-provider/flash-alias": "deepseek-flash",
  "my-provider/custom-model": "D:/models/custom/tokenizer.json",
  "my-gpt-alias": "o200k_base",
  "another-model": false
}
```

Remplacez les identifiants de fournisseurs et de modèles ainsi que les chemins donnés en exemple. Le plugin cherche d’abord la paire `ID du fournisseur/ID du modèle`, puis l’identifiant du modèle seul, avant d’appliquer les règles intégrées. Il accepte aussi `cl100k_base`. Ne réutilisez un alias que si vous avez vérifié que le modèle sous-jacent emploie le même encodage. Enregistrez les réglages, ouvrez une conversation avec le modèle concerné et vérifiez le résultat avec `/ctx`.

</details>

<details>
<summary>Comment l’indicateur de contexte et la commande /ctx comptent-ils les tokens ?</summary>

Lorsque la tokenisation est disponible, le plugin alimente l’indicateur de contexte intégré à DSH et sa vue détaillée. Les gabarits propres à DeepSeek estiment aussi le nombre de tokens occupés par les appels d’outils, leurs résultats, les éléments de raisonnement conservés et les pièces jointes.

Après la tokenisation, `/ctx` classe les tokens dans les catégories **汉字** (caractères chinois), **英文** (anglais) et **其他及格式** (autres éléments et mise en forme). Dans un paragraphe en chinois, la ponctuation, les nombres et les fragments mixtes peuvent relever de la dernière catégorie. Cette répartition et celle par origine des messages décrivent la même entrée. Ne les additionnez pas.

Avec les gabarits DeepSeek intégrés, le plugin commence par estimer la taille de l’entrée actuelle. Pour une requête composée uniquement de texte, il peut réserver de la place supplémentaire pour compenser une sous-estimation précédente. Il faut pour cela que l’API ait renvoyé des statistiques exploitables et que le modèle, les outils, le début de l’historique et les autres paramètres pertinents correspondent. Par exemple, si le plugin avait estimé l’entrée précédente à 10 000 tokens pour une consommation réelle de 10 200, il corrige une nouvelle estimation de 11 000 à 11 200. Les chiffres du fournisseur font foi pour la consommation et la facturation.

</details>

## Historique des résumés et conservation des données

Les consignes de compression intégrées demandent au modèle de retenir en priorité l’objectif, les dernières corrections et les contraintes impératives. Elles lui demandent de distinguer les résultats vérifiés des suggestions et des points à confirmer. Pour les conversations et les travaux d’écriture, elles lui rappellent aussi de préciser qui a dit quoi, quels liens unissent les personnages et comment l’intrigue a progressé. D’autres détails, comme les noms propres, l’origine d’une citation ou les raisons d’une décision, peuvent figurer dans des notes complémentaires conservées à part. Si le modèle ne renvoie qu’un résumé simple, le plugin essaie d’en extraire un titre et des notes.

- Le **résumé principal** accompagne les requêtes suivantes. Les **notes complémentaires** sont conservées séparément pour chaque conversation et consultées à la demande. Les passages retrouvés restent dans le contexte jusqu’à une prochaine compression. Ils ne sont pas effacés à la fin de chaque tour.
- **Chaque conversation a son propre index.** Quand vous rouvrez une conversation, ses entrées sont de nouveau accessibles. Les nouvelles conversations et les branches n’héritent pas de l’index d’une autre conversation. Les règles de DSH continuent de déterminer quels messages visibles sont repris dans une branche.
- Chaque conversation peut conserver jusqu’à **12 entrées**, pour un total de **64 Kio** au maximum. À chaque nouvel archivage après compression, le plugin retire les entrées qui n’ont été ni récupérées ni modifiées au cours des **6 derniers cycles d’archivage**. Parcourir la liste des titres ne prolonge pas leur durée de conservation.
- Un titre peut contenir jusqu’à 80 caractères et les notes complémentaires d’une entrée jusqu’à 3 000 caractères. Le plugin enregistre les résumés et les références aux passages correspondants de la conversation. La suppression ou l’expiration d’une entrée laisse intact l’historique d’origine dans DSH.
- Si le stockage JSON de DSH est disponible, l’historique des résumés peut être restauré après un redémarrage. Si le stockage est indisponible ou si l’écriture échoue, les changements risquent de ne subsister qu’en mémoire.

<details>
<summary>Comment le modèle lit-il les anciens messages en plusieurs fois ?</summary>

`recall_context` est un outil en lecture seule destiné au modèle. Vous pouvez poser vos questions en langage naturel.

| Exemple d’arguments | Fonction |
| --- | --- |
| `{}` | Lister les numéros et les titres des entrées disponibles |
| `{"query":"turquoise"}` | Chercher le terme exact dans les notes complémentaires et l’historique accessible |
| `{"query":"couverture turquoise"}` | Chercher d’abord l’expression exacte. À défaut, renvoyer les messages ou les notes contenant chacun au moins deux des mots recherchés. Le champ `matchedTerms` indique les mots trouvés dans chaque résultat. |
| `{"entry":42}` | Lire une entrée précise. Utilisez le numéro renvoyé par l’outil |
| `{"entry":42,"query":"couverture"}` | Limiter la recherche à l’entrée indiquée |

Lorsqu’il y a plusieurs résultats, l’outil les renvoie généralement par pages d’environ 1 536 tokens. Un résultat long peut à lui seul atteindre 4 096 tokens, dans la limite de la place restante pour ce tour. L’indicateur `partial` signale que l’extrait est incomplet. L’indicateur `more` signifie que la lecture peut se poursuivre. Pour continuer, le modèle peut reprendre les paramètres de recherche initiaux et passer la valeur de `next` dans `cursor`. Il peut aussi utiliser `focus` pour se rapprocher du passage trouvé.

</details>

## Questions fréquentes

**Pourquoi le bouton Summary history n’apparaît-il pas après l’installation ?**

Vérifiez que vous avez installé la bêta 1 ou une version ultérieure, que vous utilisez le profil Web choisi lors de l’installation et que vous avez redémarré DSH Web. Si le bouton est visible mais que la liste est vide, vérifiez qu’une compression prenant en charge l’archivage a déjà abouti dans cette conversation.

**Pourquoi le résumé réapparaît-il après un clic sur Delete ?**

**Delete** permet au modèle de relire le texte d’origine uniquement lors de la prochaine requête. Le résumé est ensuite rétabli. Pour apporter une correction durable, choisissez **Edit summary**. Pour retirer une entrée contenant des notes complémentaires, ouvrez **Summary history**.

**Que faire si le modèle ne retrouve pas un élément mentionné plus tôt ?**

Vérifiez que le mode actuel autorise `recall_context`, que `/ctx` affiche **离线分词** (tokenisation locale) et que l’entrée figure toujours dans **Summary history**. Essayez des mots-clés tirés de la formulation d’origine. Pour un montant, une date ou une condition formulée à la négative, demandez au modèle de lire le passage entier et de le citer mot pour mot.

**La compression garantit-elle un taux minimal de succès du cache ?**

Le plugin essaie de réutiliser les préfixes communs aux requêtes et ne consulte les notes complémentaires qu’à la demande. La compression, la modification du résumé principal, un changement de modèle ou une modification de la liste des outils peuvent influer sur le cache. Je n’ai pas encore mesuré le taux de succès global sur des tâches de très longue durée. Consultez le tableau de bord de votre fournisseur pour connaître le taux réel.

## Désinstallation

```sh
dsh plugin --profile web remove dsh-dedicated-autocompressor
```

Redémarrez DSH Web après la désinstallation.

## Retours

Vous pouvez signaler un problème dans [GitHub Issues](https://github.com/HPchick/dsh-dedicated-autocompressor/issues). Précisez les versions de DSH et du plugin, le modèle, le mode de conversation, les étapes pour reproduire le problème et le résultat observé. Avant de publier la sortie de `/ctx` ou une capture d’écran, **masquez les clés d’API, les conversations privées, les chemins locaux et toute autre information sensible**.
