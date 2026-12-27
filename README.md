# jellyfin-studios-section

Extension (plugin) **Jellyfin 12.x** qui ajoute sur la page d'accueil une section **« Studios »** :
une carte avec le logo de chaque gros studio / diffuseur (Disney, Netflix, Universal, Warner Bros., HBO…).
Un clic sur une carte ouvre une page listant **séparément les films et les séries** du studio.

![Accueil](docs/screenshots/home.png)

![Page d'un studio](docs/screenshots/studio-page.png)

## Fonctionnalités

- Section sur l'accueil du client web, avec une carte par studio : son logo, ou son nom sur sa couleur s'il n'a pas de logo (nombre de films / séries en info-bulle).
- Page studio : une page du client web comme les pages Films / Séries (sous l'en-tête de Jellyfin, à la place de
  l'accueil), avec les **Films** et les **Séries** dans deux sections distinctes, les mêmes cartes (affiches, indicateurs
  vu / non vus) que les médiathèques, tri par nom, date de sortie, date d'ajout ou note, lien vers la fiche de chaque
  élément (retour arrière vers la page studio). Sur TV (LG webOS, mise en page TV du client web), les cartes de la
  section et de la page se parcourent à la télécommande comme celles de Jellyfin (cadre de focus), la flèche retour
  de la page y est aussi accessible, et la page reste compatible avec les anciens navigateurs des TV.
- Aucune feuille de style propre : la section, la page studio et la page de paramètres n'utilisent que les classes CSS
  de jellyfin-web (cartes, rangées, titres de section, indicateurs, listes, champs et bannières du tableau de bord,
  utilitaires `flex`…), elles suivent donc le thème et la mise en page du client web (même espacement que les rangées « Ajouts récents », survol et focus des cartes de Jellyfin).
- Sélection de **20 studios par défaut**, pré-remplie dans les paramètres, où l'on peut ajouter, retirer, désactiver,
  réordonner les studios et modifier leurs patterns.
- Analyse des médiathèques : les studios lus dans les métadonnées de chaque film / série sont comparés au **pattern** de
  chaque studio (variantes séparées par `;`). L'index est mis à jour automatiquement quand la médiathèque change
  (et par la tâche planifiée « Analyze studios »).
- Respect des droits de chaque utilisateur (accès aux médiathèques, contrôle parental).
- Fonctionne **avec ou sans** les plugins [Home Screen Sections](https://github.com/IAmParadox27/jellyfin-plugin-home-sections)
  et [File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation).
- Interface en français ou en anglais selon la langue du client.

## Installation

Prérequis : Jellyfin **12.x** (testé avec 12.4).

### Depuis le dépôt de plugins (recommandé)

Tableau de bord → Extensions → **Dépôts** → ajouter :

```
https://raw.githubusercontent.com/0nano/jellyfin-studios-section/main/manifest.json
```

puis installer **Studios Section** depuis le catalogue (catégorie *General*) et redémarrer le serveur. Jellyfin propose
ensuite les nouvelles versions automatiquement. Après le redémarrage, rafraîchir la page du navigateur (Ctrl+F5) pour
charger le script de l'accueil.

### Manuellement

Télécharger `studios-section_<version>.zip` depuis les [releases](https://github.com/0nano/jellyfin-studios-section/releases),
ou le construire (SDK .NET 10) :

```bash
scripts/package.sh
```

et extraire son contenu (`Jellyfin.Plugin.StudiosSection.dll` + `meta.json`) dans un dossier
`plugins/StudiosSection_<version>/` du répertoire de données de Jellyfin (par ex. `/config/plugins/StudiosSection_1.0.0.0/`
avec Docker), puis redémarrer le serveur.

## Intégration continue et releases

- **CI** (`.github/workflows/ci.yaml`, à chaque push / pull request) : tests .NET, jsdom et des scripts de release,
  **build du paquet** `studios-section_<version>.zip` (téléchargeable dans les *artifacts* du run), puis tests de bout en bout.
- **Release** (`.github/workflows/release.yaml`) : déclenchée par un tag `v*` ou manuellement (*Actions → Release →
  Run workflow*, avec la version et un changelog optionnel) :
  1. tests puis build du zip à la version demandée (`1.2.3` → `1.2.3.0`) ;
  2. création de la release GitHub `v<version>` avec le zip ;
  3. ajout de la version dans [`manifest.json`](manifest.json) sur `main` (URL du zip, checksum MD5, `targetAbi`,
     changelog, date), les versions étant **triées de la plus récente à la plus ancienne**. Republier une version la
     remplace.

  Le changelog est, dans l'ordre : celui saisi dans le formulaire, le message du tag annoté, sinon la liste des commits
  depuis la release précédente.

```bash
git tag -a v1.1.0 -m "Nouveautés de la version"
```

```bash
git push origin v1.1.0
```

Le script `scripts/manifest.py` (Python standard, sans dépendance) lit les informations du plugin dans `build.yaml`.
Penser à y mettre à jour `targetAbi` lors d'un changement de version majeure de Jellyfin.

## Paramètres

Tableau de bord → Extensions → **Studios Section**.

![Paramètres](docs/screenshots/settings.png)

| Paramètre | Rôle |
| --- | --- |
| Afficher la section | Active / désactive la section de l'accueil. |
| Titre de la section | « Studios » si vide. |
| Position | `0` = première section, `1` = après la première…, `-1` = dernière. |
| Masquer les studios vides | Cache les studios sans film ni série (visibles par l'utilisateur). |
| Afficher le nombre de films / séries | Dans l'info-bulle de chaque carte. |
| Chargement du script de l'accueil | `Auto` (recommandé), `FileTransformation`, `IndexHtml` ou `Manual` (voir plus bas). |
| Studios | Nom, pattern, URL de logo (optionnelle), couleur de la carte, affiché ou non, ordre. |

Boutons utiles : **Tester le pattern** (liste les noms de studios des médiathèques qui correspondent),
**Restaurer les studios par défaut**, et la liste des **noms de studios trouvés dans les médiathèques**
(ceux qui ne correspondent à aucun studio configuré sont grisés).

### Syntaxe des patterns

Un pattern contient plusieurs variantes séparées par `;` (`|` et les retours à la ligne sont aussi acceptés).
Les comparaisons ignorent la casse, les accents et la ponctuation (`Warner Bros.` = `warner bros`, `Pathé` = `Pathe`,
`Metro-Goldwyn-Mayer` = `Metro Goldwyn Mayer`, `&` = `and`).

| Variante | Signification | Exemple |
| --- | --- | --- |
| `Disney` | le nom du studio **contient ces mots entiers** | correspond à « Walt Disney Pictures », « Disney+ », pas à « Disneyland » |
| `=Max` | nom **exact** | correspond à « Max », pas à « Mad Max Productions » |
| `Warner*` | **joker** sur le nom complet | « Warner Bros. Pictures » |
| `!Disney Channel` | **exclusion** des noms correspondants | `Disney;!Disney Channel` |

Exemple : `Walt Disney Pictures;Walt Disney Animation Studios;Disney+;Disney`.

### Studios par défaut

Disney, Pixar, Marvel Studios, Lucasfilm, Netflix, Prime Video, Apple TV+, HBO, Warner Bros., Universal, Paramount,
Sony Pictures (Columbia, TriStar…), 20th Century Studios, DreamWorks, Illumination, Lionsgate, MGM, Studio Ghibli, A24, Canal+.

### Logos

Pour chaque carte, dans l'ordre :

1. l'**URL de logo** saisie dans les paramètres ;
2. sinon l'image (Thumb, Logo ou Primary) de l'élément **« Studio » de Jellyfin** correspondant (nom du studio, variantes
   du pattern, puis noms trouvés dans les métadonnées) — images téléchargées par Jellyfin ou ajoutées à la main sur la
   page du studio ;
3. sinon une carte texte sur la **couleur** du studio.

Aucun logo de marque n'est embarqué dans le plugin.

## Compatibilité avec Home Screen Sections et File Transformation

Le script de l'accueil (`/StudiosSection/ClientScript`) doit être chargé par le client web :

- **File Transformation installé** (mode `Auto`) : le script est ajouté à `index.html` à la volée, sans modifier aucun
  fichier. La transformation utilise le même motif (`index.html`) que Home Screen Sections et Plugin Pages, car File
  Transformation n'exécute que le groupe de transformations d'un seul motif par fichier : tous les plugins cohabitent.
- **Sans File Transformation** (mode `Auto`) : la balise `<script>` est insérée dans `jellyfin-web/index.html`
  (entre deux marqueurs, retirée à la désinstallation). Si le dossier web n'est pas modifiable (image Docker en
  utilisateur non-root, paquet en lecture seule…), l'état est affiché en haut de la page de paramètres : installer File
  Transformation ou charger le script manuellement (mode `Manual`, par ex. via un plugin d'injection de JavaScript).

Le script ne dépend que du DOM de l'accueil (conteneur `.sections` de l'onglet Accueil), jamais du code interne du
client web :

- **accueil standard** : la section est (ré)insérée à la position choisie à chaque rendu de l'accueil ;
- **Home Screen Sections** : HSS remplace le contenu du conteneur et ordonne les sections avec la propriété CSS
  `order` ; la section reçoit l'`order` adapté et reste à sa place, y compris avec le chargement progressif (pagination).

Le script peut être chargé deux fois (File Transformation + index.html) sans effet de bord.

> Le plugin cible le **client web** (navigateur, Jellyfin Media Player, applications basées sur le client web).
> Les applications natives qui n'exécutent pas le client web (Swiftfin, Android TV…) n'affichent pas la section.

## API

| Méthode | Route | Accès |
| --- | --- | --- |
| GET | `/StudiosSection/ClientScript` | anonyme (script client) |
| GET | `/StudiosSection/Studios` | utilisateur : section et cartes (comptes propres à l'utilisateur) |
| GET | `/StudiosSection/Studios/{id}/Items` | utilisateur : `{ Studio, Movies[], Series[] }` |
| GET | `/StudiosSection/LibraryStudios` | administrateur : noms de studios des médiathèques |
| POST | `/StudiosSection/Preview` | administrateur : test d'un pattern `{ "Patterns": "..." }` |
| POST | `/StudiosSection/Refresh` | administrateur : nouvelle analyse des médiathèques |
| GET | `/StudiosSection/DefaultStudios`, `/StudiosSection/Status` | administrateur |

## Structure

Le projet suit le [template officiel des plugins Jellyfin](https://github.com/jellyfin/jellyfin-plugin-template)
(`Plugin : BasePlugin<PluginConfiguration>, IHasWebPages`, page `Configuration/configPage.html` en ressource embarquée,
`build.yaml`, analyseurs StyleCop / .NET avec warnings = erreurs).

```
Jellyfin.Plugin.StudiosSection/
  Plugin.cs, PluginServiceRegistrator.cs
  Configuration/   PluginConfiguration, StudioDefinition, DefaultStudios, configPage.html
  Matching/        StudioPattern, StudioNameNormalizer (comparaison des noms de studios)
  Library/         StudioIndex (analyse des médiathèques, cache, visibilité par utilisateur)
  Api/             StudiosSectionController + DTO
  Injection/       ClientScriptInjector, FileTransformationBridge, IndexHtmlPatcher
  ScheduledTasks/  AnalyzeStudiosTask
  Web/             studios-section.js (client, sans CSS : classes de jellyfin-web)
tests/
  Jellyfin.Plugin.StudiosSection.Tests/   tests xUnit
  Fake.FileTransformation/                double de test reproduisant l'API et le comportement de File Transformation
  js/                                     tests jsdom du script client et de la page de paramètres
  e2e/                                    tests de bout en bout sur un vrai serveur Jellyfin (Docker + Playwright)
  scripts/                                tests du script du manifest
scripts/            package.sh (zip du plugin), manifest.py (meta.json, manifest.json)
manifest.json       dépôt de plugins Jellyfin (mis à jour par la release)
```

## Tests

```bash
dotnet test Jellyfin.Plugin.StudiosSection.slnx
```

```bash
cd tests/js && npm install && npm test
```

```bash
tests/e2e/run-e2e.sh
```

```bash
python3 -m unittest discover -s tests/scripts
```

- **xUnit (159 tests)** : patterns, studios par défaut, persistance des paramètres (JSON de la page → XML sur disque →
  rechargement, y compris liste vide), analyse des médiathèques, droits par utilisateur, API, injection (index.html,
  File Transformation simulé fidèlement : appel par réflexion + Newtonsoft, composition avec d'autres plugins sur
  `index.html`, reprises), page de paramètres embarquée, tâche planifiée.
- **jsdom (29 tests)** : section sur l'accueil standard et avec le DOM de Home Screen Sections (`order`, spinner,
  pagination), ré-insertion après re-rendu, position, onglets / pages masqués, changement d'utilisateur, échec d'API sans
  rafale de requêtes, double chargement, échappement HTML, traductions, page studio (films / séries séparés, tri,
  fermeture, retour), page de paramètres (chargement, édition, ajout / suppression / ordre, sauvegarde, test de pattern).
- **Bout en bout (3 × 6 tests)** : image Docker officielle `jellyfin/jellyfin:12.4`, médiathèques générées avec des NFO,
  dans trois configurations : plugin seul, + File Transformation, + File Transformation + Plugin Pages + Home Screen
  Sections (compilés depuis leurs sources). Vérifie l'injection, l'API, les droits d'un utilisateur restreint,
  l'affichage de la section en première position, la page studio (films / séries, navigation vers une fiche et retour),
  la page de paramètres (pré-remplissage, modification, sauvegarde XML, effet sur l'accueil).
  Prérequis : Docker, SDK .NET 10, git, Node 22, Playwright + Chromium.
- **Scripts de release (13 tests)** : normalisation des versions, lecture de `build.yaml`, ajout / remplacement d'une
  version, tri de la plus récente à la plus ancienne, conservation des autres plugins, validité de `manifest.json`.

## Licence

GPL-3.0, comme le template Jellyfin.
