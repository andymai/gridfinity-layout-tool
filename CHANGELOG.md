# Changelog

## [4.582.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.581.0...gridfinity-layout-tool-v4.582.0) (2026-12-14)


### Features

* **analytics:** record when the export support ask is shown ([#6044](https://github.com/andymai/gridfinity-layout-tool/issues/6044)) ([ef404be](https://github.com/andymai/gridfinity-layout-tool/commit/ef404be8c804f7e2b3f748ed2dfa528010f82d50))
* **ask-ai:** set the layout's print bed from a layout change ([#6048](https://github.com/andymai/gridfinity-layout-tool/issues/6048)) ([899a8d3](https://github.com/andymai/gridfinity-layout-tool/commit/899a8d3dd53b274bee4dc00e19383adb94a17e2e))
* **bin-designer:** add lid fit clearance setting for magnetic and hinged lids ([#6058](https://github.com/andymai/gridfinity-layout-tool/issues/6058)) ([fc14f86](https://github.com/andymai/gridfinity-layout-tool/commit/fc14f863ca117f418b94ce9ae29c08e36830c570))
* **community:** add a capped Claude Haiku endpoint that writes design descriptions ([#6049](https://github.com/andymai/gridfinity-layout-tool/issues/6049)) ([c6d09b8](https://github.com/andymai/gridfinity-layout-tool/commit/c6d09b8096e3dc3b25fe95ca23f19803954ea09a))
* **community:** draft the publish description from the design's facts ([#6046](https://github.com/andymai/gridfinity-layout-tool/issues/6046)) ([2720e7f](https://github.com/andymai/gridfinity-layout-tool/commit/2720e7f8881ae83a7abef478df4e05cb41ed4eb4))
* **community:** let the publish form ask Claude for the description draft ([#6054](https://github.com/andymai/gridfinity-layout-tool/issues/6054)) ([239b25c](https://github.com/andymai/gridfinity-layout-tool/commit/239b25c59681c5bfce7622c6a1bd3346c091963d))


### Bug Fixes

* **ask-ai:** give the room around the grid in a shaped drawer, and the shift that centers it ([#6047](https://github.com/andymai/gridfinity-layout-tool/issues/6047)) ([ef27800](https://github.com/andymai/gridfinity-layout-tool/commit/ef27800eff76c26fee41315d6d36364997186ca1))
* **ask-ai:** keep the chat's drawer limits in a plan, and name the side that a pocket leans along ([#6035](https://github.com/andymai/gridfinity-layout-tool/issues/6035)) ([17ea308](https://github.com/andymai/gridfinity-layout-tool/commit/17ea308cdb6d02edc4722dde652ae0936bafbac0))
* **ask-ai:** key no bin as changed on a card that changes no bin ([#6051](https://github.com/andymai/gridfinity-layout-tool/issues/6051)) ([8b8ef81](https://github.com/andymai/gridfinity-layout-tool/commit/8b8ef8136bffaf7f1b89003da2fabd12abcdf2a6))
* **ask-ai:** link a docs page that an answer names without /docs ([#6043](https://github.com/andymai/gridfinity-layout-tool/issues/6043)) ([c93ccf0](https://github.com/andymai/gridfinity-layout-tool/commit/c93ccf0959f0885d58fef16d66b4d0dcd0a9723c))
* **ask-ai:** say that the open layout is an unsaved plan when the baseplate read finds no saved layout ([#6050](https://github.com/andymai/gridfinity-layout-tool/issues/6050)) ([bd8520c](https://github.com/andymai/gridfinity-layout-tool/commit/bd8520ce89943bec11ae5a1ef99d4243597a5a06))
* **bin-designer:** offer a Lid base only the joints that fit over a lip ([#6053](https://github.com/andymai/gridfinity-layout-tool/issues/6053)) ([5010350](https://github.com/andymai/gridfinity-layout-tool/commit/50103508b65c6219a5e8b8e05c29f5318db6a168))
* **i18n:** fall back to english when locale strings are not loaded ([#6057](https://github.com/andymai/gridfinity-layout-tool/issues/6057)) ([6812b2e](https://github.com/andymai/gridfinity-layout-tool/commit/6812b2ebf78a9cf555db0984958fb111432cfbfd)), closes [#6045](https://github.com/andymai/gridfinity-layout-tool/issues/6045)

## [4.581.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.580.0...gridfinity-layout-tool-v4.581.0) (2026-12-14)


### Features

* **ask-ai:** copy the open bin design under a new name ([#6008](https://github.com/andymai/gridfinity-layout-tool/issues/6008)) ([dd94117](https://github.com/andymai/gridfinity-layout-tool/commit/dd94117abb54b10cb9ee5560eb0342bff3333fea))
* **ask-ai:** make up to 8 new designs in one design card ([#6017](https://github.com/andymai/gridfinity-layout-tool/issues/6017)) ([e67fe9a](https://github.com/andymai/gridfinity-layout-tool/commit/e67fe9a94e0e7c04cdd7427d12cee10f8a165655))
* **ask-ai:** mark a wrong photo scale and record the scale in the trace ([#6009](https://github.com/andymai/gridfinity-layout-tool/issues/6009)) ([fd8e8f6](https://github.com/andymai/gridfinity-layout-tool/commit/fd8e8f6d021673081c7ffe59909c0fe8cb9d126e))
* **ask-ai:** propose Low-profile base with propose_changes ([#6019](https://github.com/andymai/gridfinity-layout-tool/issues/6019)) ([32b9790](https://github.com/andymai/gridfinity-layout-tool/commit/32b97907831f7821cc247b1da1881c38974d284d)), closes [#5997](https://github.com/andymai/gridfinity-layout-tool/issues/5997)
* **ask-ai:** rename a saved design or layout from Ask AI ([#6011](https://github.com/andymai/gridfinity-layout-tool/issues/6011)) ([f5278b4](https://github.com/andymai/gridfinity-layout-tool/commit/f5278b46694c4cd8bfbbfb844ee0ee22535b6e7c))
* **ask-ai:** report Low-profile base in the baseplate and layout reads ([#6005](https://github.com/andymai/gridfinity-layout-tool/issues/6005)) ([c75eb52](https://github.com/andymai/gridfinity-layout-tool/commit/c75eb52032665640d651ffd98bf4b816d686dd4b))
* **ask-ai:** scale a photo trace to one length that the reader gives ([#6015](https://github.com/andymai/gridfinity-layout-tool/issues/6015)) ([204dd7b](https://github.com/andymai/gridfinity-layout-tool/commit/204dd7b97a6d7413b97265ec057e5af5f640c2bc))
* **ask-ai:** turn Low-profile base on or off from the baseplate change card ([#6016](https://github.com/andymai/gridfinity-layout-tool/issues/6016)) ([fbcbc49](https://github.com/andymai/gridfinity-layout-tool/commit/fbcbc49984272677f43ec52780273d40469c6b9d))
* **baseplate:** offer to place bins in the same drawer after an export ([#6032](https://github.com/andymai/gridfinity-layout-tool/issues/6032)) ([77508ec](https://github.com/andymai/gridfinity-layout-tool/commit/77508ecc1327494a4abfbf657e4ab77c8b72b88a))
* **baseplate:** preview a proposed Low-profile base on the plate ([#6006](https://github.com/andymai/gridfinity-layout-tool/issues/6006)) ([35f2b90](https://github.com/andymai/gridfinity-layout-tool/commit/35f2b903cded9b7efdc6dd9f973a025d6066e308))
* **content:** show the updated date on guide pages ([#6029](https://github.com/andymai/gridfinity-layout-tool/issues/6029)) ([908325d](https://github.com/andymai/gridfinity-layout-tool/commit/908325d8136ec34bd8f2ea0969b1a9a0a3596bcf))
* **core:** add a setLowProfileBase op to the layout change set ([#6007](https://github.com/andymai/gridfinity-layout-tool/issues/6007)) ([92d0470](https://github.com/andymai/gridfinity-layout-tool/commit/92d04703b7161d73184b6a91fe81047a3bcd9baa))
* **docs:** add a public What's new page built from the app's entries ([#6030](https://github.com/andymai/gridfinity-layout-tool/issues/6030)) ([e34b065](https://github.com/andymai/gridfinity-layout-tool/commit/e34b065df8a91dd2c1ee3acf63170c8ff70d5f73))
* **docs:** add a trading card drawer recipe and a Card Collection gallery layout ([#6034](https://github.com/andymai/gridfinity-layout-tool/issues/6034)) ([30fcb28](https://github.com/andymai/gridfinity-layout-tool/commit/30fcb28058e07aa6122a0da4d853ccbd9bf12cf0))
* **export:** let designs with one text style share label sheets ([#6033](https://github.com/andymai/gridfinity-layout-tool/issues/6033)) ([0f315b5](https://github.com/andymai/gridfinity-layout-tool/commit/0f315b5b0195fafb4cff48b1a5dea02527f100c7))
* **mcp:** retire mcp_tool_called, and add the model and access to MCP Analytics ([#6018](https://github.com/andymai/gridfinity-layout-tool/issues/6018)) ([075cc88](https://github.com/andymai/gridfinity-layout-tool/commit/075cc88adca9758efd08ad5b9071d366c766fbda))
* **mcp:** send MCP Analytics events to PostHog ([#6010](https://github.com/andymai/gridfinity-layout-tool/issues/6010)) ([816b3c8](https://github.com/andymai/gridfinity-layout-tool/commit/816b3c88300601e6710614412982d2d21066ef79))
* **seo:** list the project's social profiles in its Organization data ([#6026](https://github.com/andymai/gridfinity-layout-tool/issues/6026)) ([d8c6099](https://github.com/andymai/gridfinity-layout-tool/commit/d8c6099a47e0772e57dfacbc8d5990ededf10e04))
* **sidebar:** put the drawer size first in the layout sidebar ([#6031](https://github.com/andymai/gridfinity-layout-tool/issues/6031)) ([0fb592e](https://github.com/andymai/gridfinity-layout-tool/commit/0fb592e56a3bd4eb87f11011c2cc27c451b71023))
* **slant:** take the Experimental label off Slant ([#6004](https://github.com/andymai/gridfinity-layout-tool/issues/6004)) ([bcde7cd](https://github.com/andymai/gridfinity-layout-tool/commit/bcde7cd8c08b09f1b77c4577e8214516f9d1e972))
* **supporters:** send a PostHog event for each Ko-fi payment ([#6027](https://github.com/andymai/gridfinity-layout-tool/issues/6027)) ([d59a913](https://github.com/andymai/gridfinity-layout-tool/commit/d59a913b6355b25e2cb43815b9510433223c326e))


### Bug Fixes

* **factory:** list new relative imports in the worker's self-review ([#6020](https://github.com/andymai/gridfinity-layout-tool/issues/6020)) ([37da9d0](https://github.com/andymai/gridfinity-layout-tool/commit/37da9d0a1d786e4ea57df8a59c0e2a9fb0278128))
* **mcp:** name 2025-era clients and keep caller text out of MCP Analytics ([#6013](https://github.com/andymai/gridfinity-layout-tool/issues/6013)) ([31cf35a](https://github.com/andymai/gridfinity-layout-tool/commit/31cf35aa592a15cfb886bcf7d690bb7b74989d30))
* **seo:** describe today's app in the home page crawler fallback ([#6022](https://github.com/andymai/gridfinity-layout-tool/issues/6022)) ([dc6e3a8](https://github.com/andymai/gridfinity-layout-tool/commit/dc6e3a8cc8a875d1245869c532b65ce833a0902d))

## [4.580.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.579.0...gridfinity-layout-tool-v4.580.0) (2026-12-13)


### Features

* **ask-ai:** accept gridShiftX and gridShiftY in baseplate changes ([#5955](https://github.com/andymai/gridfinity-layout-tool/issues/5955)) ([2b6cdf3](https://github.com/andymai/gridfinity-layout-tool/commit/2b6cdf35871d551260db365a9945973df620dfda)), closes [#5919](https://github.com/andymai/gridfinity-layout-tool/issues/5919)
* **ask-ai:** add knife slot pockets from the editor's presets ([#5967](https://github.com/andymai/gridfinity-layout-tool/issues/5967)) ([ab58dad](https://github.com/andymai/gridfinity-layout-tool/commit/ab58dadebbce4e213e76fe0e038bb8382e437953))
* **ask-ai:** apply a grid shift from the baseplate change card ([#5961](https://github.com/andymai/gridfinity-layout-tool/issues/5961)) ([3198a43](https://github.com/andymai/gridfinity-layout-tool/commit/3198a43f82a3548efe0c4f67fe11194d7f1d838f)), closes [#5920](https://github.com/andymai/gridfinity-layout-tool/issues/5920)
* **ask-ai:** ask before a new plan replaces an edited plan ([#5985](https://github.com/andymai/gridfinity-layout-tool/issues/5985)) ([346ba30](https://github.com/andymai/gridfinity-layout-tool/commit/346ba304f7f687957715e35bc33f139ff0e4ae4a))
* **ask-ai:** carry check findings in the change tool results ([#5956](https://github.com/andymai/gridfinity-layout-tool/issues/5956)) ([3e73ebc](https://github.com/andymai/gridfinity-layout-tool/commit/3e73ebcb7cebf03cbdb2f932e3ffd55bf27642b8)), closes [#5932](https://github.com/andymai/gridfinity-layout-tool/issues/5932)
* **ask-ai:** change the app language from Ask AI ([#5972](https://github.com/andymai/gridfinity-layout-tool/issues/5972)) ([fa3e9c2](https://github.com/andymai/gridfinity-layout-tool/commit/fa3e9c2170902ed492efe2199b033074120b72cf)), closes [#5927](https://github.com/andymai/gridfinity-layout-tool/issues/5927)
* **ask-ai:** change the General and Accessibility settings from Ask AI ([#5966](https://github.com/andymai/gridfinity-layout-tool/issues/5966)) ([e5cbbcc](https://github.com/andymai/gridfinity-layout-tool/commit/e5cbbcc35c87670fe0b95114711e9f5deb7754a5)), closes [#5923](https://github.com/andymai/gridfinity-layout-tool/issues/5923)
* **ask-ai:** change the new-layout defaults from Ask AI ([#5969](https://github.com/andymai/gridfinity-layout-tool/issues/5969)) ([d686877](https://github.com/andymai/gridfinity-layout-tool/commit/d6868772eabe270cf5125db3ca16525e3b0ec99c))
* **ask-ai:** change the Print & material settings from Ask AI ([#5968](https://github.com/andymai/gridfinity-layout-tool/issues/5968)) ([1487b77](https://github.com/andymai/gridfinity-layout-tool/commit/1487b77bdf5bf18ae952ddc06edc3983263ccd04))
* **ask-ai:** change the SpaceMouse settings from Ask AI ([#5973](https://github.com/andymai/gridfinity-layout-tool/issues/5973)) ([9d965ef](https://github.com/andymai/gridfinity-layout-tool/commit/9d965eff3f0e9c192532a221e1fac82d40e185e4))
* **ask-ai:** check a proposed baseplate change before Apply ([#5981](https://github.com/andymai/gridfinity-layout-tool/issues/5981)) ([4d74d69](https://github.com/andymai/gridfinity-layout-tool/commit/4d74d699d8b453c5da7fd6e4717dfa67ce36d402))
* **ask-ai:** check a proposed layout change before Apply ([#5980](https://github.com/andymai/gridfinity-layout-tool/issues/5980)) ([b231c96](https://github.com/andymai/gridfinity-layout-tool/commit/b231c96f80f745164d03c50aa56a58d284870762))
* **ask-ai:** check a proposed pocket or design change before Apply ([#5965](https://github.com/andymai/gridfinity-layout-tool/issues/5965)) ([2a6a768](https://github.com/andymai/gridfinity-layout-tool/commit/2a6a7688b931101198d6d5b55c191976c832b585))
* **ask-ai:** list the findings of a design or pocket change on its card ([#5977](https://github.com/andymai/gridfinity-layout-tool/issues/5977)) ([0cfd5f1](https://github.com/andymai/gridfinity-layout-tool/commit/0cfd5f11725a2cf257d25f9cbc7b1c102879b13d))
* **ask-ai:** propose a grid shift with propose_changes ([#5960](https://github.com/andymai/gridfinity-layout-tool/issues/5960)) ([f011042](https://github.com/andymai/gridfinity-layout-tool/commit/f011042359aa504d47b19cfc40abc53da83ecbce)), closes [#5917](https://github.com/andymai/gridfinity-layout-tool/issues/5917)
* **ask-ai:** propose changes to the unsaved plan in place ([#5979](https://github.com/andymai/gridfinity-layout-tool/issues/5979)) ([bb96c80](https://github.com/andymai/gridfinity-layout-tool/commit/bb96c8075e19941b5f64369831e2be206b871c5f))
* **ask-ai:** read the knife of each knife slot pocket ([#5962](https://github.com/andymai/gridfinity-layout-tool/issues/5962)) ([84f5b85](https://github.com/andymai/gridfinity-layout-tool/commit/84f5b85e1194dc902a59c8cd75bc686003af5b5c))
* **ask-ai:** record the chat turns that a request sent and lost ([#5909](https://github.com/andymai/gridfinity-layout-tool/issues/5909)) ([484e8db](https://github.com/andymai/gridfinity-layout-tool/commit/484e8db6792d869323e666441b549843d099261f))
* **ask-ai:** report the grid shift in the baseplate and layout reads ([#5949](https://github.com/andymai/gridfinity-layout-tool/issues/5949)) ([07a91dc](https://github.com/andymai/gridfinity-layout-tool/commit/07a91dc4ab8f7da376c47f0dd1a21240c4bf470f))
* **ask-ai:** turn Labs features on and off from Ask AI ([#5974](https://github.com/andymai/gridfinity-layout-tool/issues/5974)) ([b09eeb5](https://github.com/andymai/gridfinity-layout-tool/commit/b09eeb5627a30e290a9ce74809c8f5b79648adaa))
* **ask-ai:** turn STL search sites on and off from Ask AI ([#5970](https://github.com/andymai/gridfinity-layout-tool/issues/5970)) ([4c2dc10](https://github.com/andymai/gridfinity-layout-tool/commit/4c2dc10b6ceef208a391753b16a63e385e9a9128))
* **baseplate:** preview a proposed grid shift on the plate ([#5951](https://github.com/andymai/gridfinity-layout-tool/issues/5951)) ([cf455de](https://github.com/andymai/gridfinity-layout-tool/commit/cf455deeddbe91c5ea6189532f9862f7279c1a86))
* **core:** add a setGridShift op to the layout change set ([#5950](https://github.com/andymai/gridfinity-layout-tool/issues/5950)) ([30164dd](https://github.com/andymai/gridfinity-layout-tool/commit/30164dd91eb53d14fe14a3c95372d9886a57fd1d))
* **core:** let a change set apply to an unsaved plan ([#5964](https://github.com/andymai/gridfinity-layout-tool/issues/5964)) ([bca1e02](https://github.com/andymai/gridfinity-layout-tool/commit/bca1e029bcc3298aabf5a1429f31e30099bb9f06))


### Bug Fixes

* **ask-ai:** answer questions about printing the app's files, and keep tool internals out of answers ([#5945](https://github.com/andymai/gridfinity-layout-tool/issues/5945)) ([9089459](https://github.com/andymai/gridfinity-layout-tool/commit/90894599ce4cfbed447f86a018fef98435bd4771))
* **ask-ai:** keep a stream event whole when it holds a line separator ([#5948](https://github.com/andymai/gridfinity-layout-tool/issues/5948)) ([6f1bfad](https://github.com/andymai/gridfinity-layout-tool/commit/6f1bfadde4a491b7d6a3d6dc7b83bdefbcfef40c))
* **ask-ai:** name every pocket option and head in the pocket tool descriptions ([#5947](https://github.com/andymai/gridfinity-layout-tool/issues/5947)) ([e326208](https://github.com/andymai/gridfinity-layout-tool/commit/e3262087559129c474ec592775823379793deb49))
* **ask-ai:** name the accepted keys in the design and baseplate change tools ([#5958](https://github.com/andymai/gridfinity-layout-tool/issues/5958)) ([0b281d6](https://github.com/andymai/gridfinity-layout-tool/commit/0b281d65c281465a28037941514db390346e9fc9))
* **factory:** add a label before the old one goes, so the gate never sees a free PR ([#5982](https://github.com/andymai/gridfinity-layout-tool/issues/5982)) ([51f9a6c](https://github.com/andymai/gridfinity-layout-tool/commit/51f9a6cfccceefad54b55826cc79ca031206bc73))
* **factory:** hold a PR whose checks fail only with main, and merge main in a fix round ([#5988](https://github.com/andymai/gridfinity-layout-tool/issues/5988)) ([d62e0f9](https://github.com/andymai/gridfinity-layout-tool/commit/d62e0f98399926d1f9e7fa001b97a739182f0fc5))
* **mcp:** name every accepted field in the MCP tool descriptions ([#5959](https://github.com/andymai/gridfinity-layout-tool/issues/5959)) ([e315927](https://github.com/andymai/gridfinity-layout-tool/commit/e315927e646881c1375265a8e8587da5f34c6d69))

## [4.579.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.578.0...gridfinity-layout-tool-v4.579.0) (2026-12-13)


### Features

* **designer:** play clips for the depth mode, lean, entry edge and cradle of a pocket ([#5899](https://github.com/andymai/gridfinity-layout-tool/issues/5899)) ([0c3d162](https://github.com/andymai/gridfinity-layout-tool/commit/0c3d162c2f3d93bc2ab61c0893c2738e09e3e6d2))
* **designer:** say under the size when a bin is past the print bed, with a jump to Print fit ([#5906](https://github.com/andymai/gridfinity-layout-tool/issues/5906)) ([691f4bf](https://github.com/andymai/gridfinity-layout-tool/commit/691f4bf2cadd53b355b125cb48400ab15465895d))
* **layout:** mark the half-unit lines on the grid in half-grid mode ([#5905](https://github.com/andymai/gridfinity-layout-tool/issues/5905)) ([7fad38c](https://github.com/andymai/gridfinity-layout-tool/commit/7fad38cf9bce07e37980484db458ccd016dd02b4))


### Bug Fixes

* **designer:** keep a floor over the seams between feet in a To floor cutout ([#5897](https://github.com/andymai/gridfinity-layout-tool/issues/5897)) ([8acb15a](https://github.com/andymai/gridfinity-layout-tool/commit/8acb15a0e15b424ceb7712247229ac0852b07aad))
* **designer:** keep the cut editor's selection toolbar inside the pane ([#5903](https://github.com/andymai/gridfinity-layout-tool/issues/5903)) ([e0749d6](https://github.com/andymai/gridfinity-layout-tool/commit/e0749d6e9f14665a2dbc64c8be13c528f7c95561))
* **designer:** state only the conflict in the Lightweight floor hints ([#5904](https://github.com/andymai/gridfinity-layout-tool/issues/5904)) ([3ce59cf](https://github.com/andymai/gridfinity-layout-tool/commit/3ce59cfea8b67b9f6005175576e1fcf910668b03))
* **designer:** stop a fixed or leaning pocket above the seams between feet ([#5902](https://github.com/andymai/gridfinity-layout-tool/issues/5902)) ([7596725](https://github.com/andymai/gridfinity-layout-tool/commit/759672599de5961932c7f4c5fc7332669f6a8dde))

## [4.578.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.577.0...gridfinity-layout-tool-v4.578.0) (2026-12-12)


### Features

* **layout:** play clips for the Layers, Categories and Bin list panels ([#5895](https://github.com/andymai/gridfinity-layout-tool/issues/5895)) ([1684c39](https://github.com/andymai/gridfinity-layout-tool/commit/1684c3998b488cd38f060b6a8513bb38d3156c43))

## [4.577.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.576.0...gridfinity-layout-tool-v4.577.0) (2026-12-12)


### Features

* **baseplate:** play clips for six options in the Base section ([#5891](https://github.com/andymai/gridfinity-layout-tool/issues/5891)) ([8761670](https://github.com/andymai/gridfinity-layout-tool/commit/87616704f1dfbc41e380ee1489892e714051cf5a))
* **baseplate:** play clips of the connector styles and the vertical stack ([#5892](https://github.com/andymai/gridfinity-layout-tool/issues/5892)) ([b328cdb](https://github.com/andymai/gridfinity-layout-tool/commit/b328cdb2a42966b64aaef09728c5def3f22428c8))

## [4.576.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.575.0...gridfinity-layout-tool-v4.576.0) (2026-12-12)


### Features

* **designer:** play clips of the lip notches, handle rest, and sliding tray ([#5885](https://github.com/andymai/gridfinity-layout-tool/issues/5885)) ([78bf19e](https://github.com/andymai/gridfinity-layout-tool/commit/78bf19e84224afe754be6b0d42c38948c5f76804))
* **designer:** play clips of the stacking lip, screw holes, crush ribs, and floor and lid text ([#5883](https://github.com/andymai/gridfinity-layout-tool/issues/5883)) ([5e6e0a7](https://github.com/andymai/gridfinity-layout-tool/commit/5e6e0a7a4b7100731098e854b60bbe14a9ac3b69))


### Bug Fixes

* **designer:** seat the sliding tray on its rails when the bin has no lid ([#5884](https://github.com/andymai/gridfinity-layout-tool/issues/5884)) ([87284b5](https://github.com/andymai/gridfinity-layout-tool/commit/87284b511a1667b521a536bee434654458797868))
* **labels:** centre label text on its ink ([#5882](https://github.com/andymai/gridfinity-layout-tool/issues/5882)) ([f73ba67](https://github.com/andymai/gridfinity-layout-tool/commit/f73ba674a2c56d4922bc30abd7b0406b94976990))

## [4.575.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.574.0...gridfinity-layout-tool-v4.575.0) (2026-12-12)


### Features

* **ask-ai:** arrange pockets at a gap under 1.2 mm, down to two nozzle lines, and flag the thin plastic ([#5855](https://github.com/andymai/gridfinity-layout-tool/issues/5855)) ([2c6ab66](https://github.com/andymai/gridfinity-layout-tool/commit/2c6ab66e0d610fbaf97e23a8a229053116f0c2fa))
* **designer:** add a text group with floor text and typography ([#5858](https://github.com/andymai/gridfinity-layout-tool/issues/5858)) ([6f298a2](https://github.com/andymai/gridfinity-layout-tool/commit/6f298a248e27708f5d9d6a20a3ad67cb1b1dc5a1)), closes [#5823](https://github.com/andymai/gridfinity-layout-tool/issues/5823)
* **designer:** add a top group for the stacking lip and the lid ([#5851](https://github.com/andymai/gridfinity-layout-tool/issues/5851)) ([e869751](https://github.com/andymai/gridfinity-layout-tool/commit/e869751b77ffee887fde1a1200b995770cb7c488))
* **designer:** link label tab text and cutout labels from the text group ([#5860](https://github.com/andymai/gridfinity-layout-tool/issues/5860)) ([8535909](https://github.com/andymai/gridfinity-layout-tool/commit/85359094130d5a60cf0aaff8e317a46b60c33ac3))
* **designer:** move label slots and drainage holes to the groups they belong to ([#5854](https://github.com/andymai/gridfinity-layout-tool/issues/5854)) ([2e1d0e0](https://github.com/andymai/gridfinity-layout-tool/commit/2e1d0e02c5b542facad52e5dffe2cb7641d2a90e))
* **designer:** move lid text into the text group and give it a position ([#5864](https://github.com/andymai/gridfinity-layout-tool/issues/5864)) ([d7bcb62](https://github.com/andymai/gridfinity-layout-tool/commit/d7bcb626ac4766c13e8df5822c62192ce5757cdd)), closes [#5825](https://github.com/andymai/gridfinity-layout-tool/issues/5825)
* **designer:** move units, print bed and nozzle out of finishing ([#5857](https://github.com/andymai/gridfinity-layout-tool/issues/5857)) ([88365f9](https://github.com/andymai/gridfinity-layout-tool/commit/88365f9b66c152ba2facd3a07027d3137821ac4c)), closes [#5822](https://github.com/andymai/gridfinity-layout-tool/issues/5822)
* **designer:** move wall text into the text group ([#5862](https://github.com/andymai/gridfinity-layout-tool/issues/5862)) ([5a9f602](https://github.com/andymai/gridfinity-layout-tool/commit/5a9f602dce24e67654be562d9a7b6885faab202e)), closes [#5824](https://github.com/andymai/gridfinity-layout-tool/issues/5824)
* **designer:** rename the finishing group to appearance ([#5863](https://github.com/andymai/gridfinity-layout-tool/issues/5863)) ([d6554d4](https://github.com/andymai/gridfinity-layout-tool/commit/d6554d479e95ddc7f11233251b7fc211d099076d))
* **designer:** show each caption's own style with a reset ([#5866](https://github.com/andymai/gridfinity-layout-tool/issues/5866)) ([1891c38](https://github.com/andymai/gridfinity-layout-tool/commit/1891c3872bd1eddd8b5a05ac987567990c7ffeef))
* **designer:** show the shared text look as one short block ([#5861](https://github.com/andymai/gridfinity-layout-tool/issues/5861)) ([5230e82](https://github.com/andymai/gridfinity-layout-tool/commit/5230e820173b0a3adb1acca69df3ff5d5c726f88))
* **factory:** triage PostHog error reports and close the noise ([#5872](https://github.com/andymai/gridfinity-layout-tool/issues/5872)) ([a1fbdfb](https://github.com/andymai/gridfinity-layout-tool/commit/a1fbdfb6671c0c127c47b4d7ce8c20b348aa3dc9))
* **settings:** choose the currency of every cost, with the browser's region as the default ([#5859](https://github.com/andymai/gridfinity-layout-tool/issues/5859)) ([b106996](https://github.com/andymai/gridfinity-layout-tool/commit/b106996c9cb53ab18c14e3b9920ce70d6d29f679))
* **settings:** price filament at a typical price in the currency until the maker types one ([#5865](https://github.com/andymai/gridfinity-layout-tool/issues/5865)) ([c5b3c0a](https://github.com/andymai/gridfinity-layout-tool/commit/c5b3c0ad2834d5d29c125cae2ae6b2eb72a1a43d))


### Bug Fixes

* **ask-ai:** group a proposed design change by the current panel groups ([#5875](https://github.com/andymai/gridfinity-layout-tool/issues/5875)) ([86785c2](https://github.com/andymai/gridfinity-layout-tool/commit/86785c2660a620e90b3754fa2872da9eca44c670))
* **ask-ai:** speak about the app, and work out what the pages leave open ([#5853](https://github.com/andymai/gridfinity-layout-tool/issues/5853)) ([dab68af](https://github.com/andymai/gridfinity-layout-tool/commit/dab68aff7f1be34f4cb21dea891068f2de759983))
* **designer:** correct the rail summaries and the names of moved settings ([#5873](https://github.com/andymai/gridfinity-layout-tool/issues/5873)) ([f0723cb](https://github.com/andymai/gridfinity-layout-tool/commit/f0723cb3e13ef2efff10747beaf4c42fdb6d90fd))
* **designer:** give every text caption the same position and rotation controls ([#5874](https://github.com/andymai/gridfinity-layout-tool/issues/5874)) ([20bb507](https://github.com/andymai/gridfinity-layout-tool/commit/20bb507499444f24fc379e7e150908d7e35a53bb))
* **factory:** read failed job logs that carry colors ([#5871](https://github.com/andymai/gridfinity-layout-tool/issues/5871)) ([9129728](https://github.com/andymai/gridfinity-layout-tool/commit/9129728f40cdf65ead90ab03d9d0d4666ab822ba))

## [4.574.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.573.1...gridfinity-layout-tool-v4.574.0) (2026-12-12)


### Features

* **ask-ai:** resize the grid in a layout change ([#5844](https://github.com/andymai/gridfinity-layout-tool/issues/5844)) ([7058ddd](https://github.com/andymai/gridfinity-layout-tool/commit/7058ddd2c6f44b8ed3d4cfacb98d559d3b63048d))
* **designer:** give wall text its own style layer ([#5838](https://github.com/andymai/gridfinity-layout-tool/issues/5838)) ([9787d5f](https://github.com/andymai/gridfinity-layout-tool/commit/9787d5f37d05e2f899f8577ce0cff13f36dbaa43))
* **designer:** show the scroll view's groups in the rail view ([#5845](https://github.com/andymai/gridfinity-layout-tool/issues/5845)) ([d4a1783](https://github.com/andymai/gridfinity-layout-tool/commit/d4a17833277277d75c30850afed712d10ebe4e43))
* **factory:** let main's newer commits get a PR more merge rounds ([#5846](https://github.com/andymai/gridfinity-layout-tool/issues/5846)) ([bd60552](https://github.com/andymai/gridfinity-layout-tool/commit/bd605528a9ae57a36b4bd5409ed897abead6acb9))
* **scan:** say why the GPU trace takes no photo, and stop waiting sooner ([#5847](https://github.com/andymai/gridfinity-layout-tool/issues/5847)) ([0ef4722](https://github.com/andymai/gridfinity-layout-tool/commit/0ef4722bc638f80d9f627f886c383daa22951889))


### Bug Fixes

* **ask-ai:** answer at the last step of a turn, and stop retrying refused changes ([#5830](https://github.com/andymai/gridfinity-layout-tool/issues/5830)) ([c6e6886](https://github.com/andymai/gridfinity-layout-tool/commit/c6e6886e0e829de9c25bf7a311bbb2c9df13ba14))
* **ask-ai:** name each wall pattern in the design read ([#5834](https://github.com/andymai/gridfinity-layout-tool/issues/5834)) ([0175e72](https://github.com/andymai/gridfinity-layout-tool/commit/0175e7230db2f028510b7867018106217c3d096c))
* **ask-ai:** send a ruler in a photo to Draw a ruler, and name outline ids ([#5837](https://github.com/andymai/gridfinity-layout-tool/issues/5837)) ([8cd9a72](https://github.com/andymai/gridfinity-layout-tool/commit/8cd9a7257b2c35924248dd77ff5ba28720b594f0))
* **designer:** keep color names and short labels whole in a narrow panel ([#5833](https://github.com/andymai/gridfinity-layout-tool/issues/5833)) ([925a2f4](https://github.com/andymai/gridfinity-layout-tool/commit/925a2f444a5aad7bdac2396bf5c4af3ecd872673))
* **designer:** keep option labels on one line in a narrow panel ([#5836](https://github.com/andymai/gridfinity-layout-tool/issues/5836)) ([6e31760](https://github.com/andymai/gridfinity-layout-tool/commit/6e3176063aa558ce233e33c9afa8adea1132f050))
* **designer:** keep slider end labels and wall cutout steppers inside their rows ([#5831](https://github.com/andymai/gridfinity-layout-tool/issues/5831)) ([6016254](https://github.com/andymai/gridfinity-layout-tool/commit/60162545f6c6c6c0226761cd02da647d5690d9fd)), closes [#5812](https://github.com/andymai/gridfinity-layout-tool/issues/5812)
* **designer:** keep the rail pages and the size row inside a narrow panel ([#5832](https://github.com/andymai/gridfinity-layout-tool/issues/5832)) ([f1eec35](https://github.com/andymai/gridfinity-layout-tool/commit/f1eec35b47f643672d60103f7a6870d9456b7b84))
* **designer:** put option tiles in fewer columns when their names do not fit ([#5841](https://github.com/andymai/gridfinity-layout-tool/issues/5841)) ([af1b37e](https://github.com/andymai/gridfinity-layout-tool/commit/af1b37e5ba972fcef46c96eb07af041d1dab1d3d))
* **generation:** move to brepjs 20.32.2 so tracked captions build in the draft ([#5843](https://github.com/andymai/gridfinity-layout-tool/issues/5843)) ([0b38dc4](https://github.com/andymai/gridfinity-layout-tool/commit/0b38dc46ead00c6c19e887cb9c21a4c1527f6030))


### Performance

* **scan:** keep the GPU up only while a scan stays open ([#5849](https://github.com/andymai/gridfinity-layout-tool/issues/5849)) ([31366ec](https://github.com/andymai/gridfinity-layout-tool/commit/31366ecacd86b1791d51b9329e64a7c58966b751))
* **trace:** download the model weights before the source copy ([#5810](https://github.com/andymai/gridfinity-layout-tool/issues/5810)) ([e4d2146](https://github.com/andymai/gridfinity-layout-tool/commit/e4d2146f802f9b9d749fdb808a7d767840ca4e90))

## [4.573.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.573.0...gridfinity-layout-tool-v4.573.1) (2026-12-11)


### Bug Fixes

* **factory:** read a null mergeable state as not known yet ([#5802](https://github.com/andymai/gridfinity-layout-tool/issues/5802)) ([7061f8b](https://github.com/andymai/gridfinity-layout-tool/commit/7061f8baae2e71bee036680db65fee4c232c9b09))
* **mcp:** name the 503 answers that an upload sends again ([#5799](https://github.com/andymai/gridfinity-layout-tool/issues/5799)) ([1d52a87](https://github.com/andymai/gridfinity-layout-tool/commit/1d52a87079f8f6293ab9930445ac47c318deed7e))

## [4.573.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.572.1...gridfinity-layout-tool-v4.573.0) (2026-12-11)


### Features

* **mcp:** add the MCP Registry entry for the public server ([#5773](https://github.com/andymai/gridfinity-layout-tool/issues/5773)) ([0c19b49](https://github.com/andymai/gridfinity-layout-tool/commit/0c19b49858d0f8cb44a8c8f282c08165da880fc3))
* **mcp:** open a photo scan and cut pockets from its traces ([#5775](https://github.com/andymai/gridfinity-layout-tool/issues/5775)) ([14dc560](https://github.com/andymai/gridfinity-layout-tool/commit/14dc560e9a9f393454eaaa9bba6e48ef4e80f07b))
* **mcp:** save scanned pockets to the cutout library ([#5778](https://github.com/andymai/gridfinity-layout-tool/issues/5778)) ([9d3d48b](https://github.com/andymai/gridfinity-layout-tool/commit/9d3d48b53d989ff0978fa187d6297c7ab2c35a10))
* **mcp:** send a photo file to a photo scan ([#5790](https://github.com/andymai/gridfinity-layout-tool/issues/5790)) ([89edd58](https://github.com/andymai/gridfinity-layout-tool/commit/89edd58bf0a4e3f6b2b0c7785f855c0652dc4c66))
* **scan:** run the scan page's trace steps in Node ([#5779](https://github.com/andymai/gridfinity-layout-tool/issues/5779)) ([9a527c0](https://github.com/andymai/gridfinity-layout-tool/commit/9a527c005fae602544536a7381415e0e816b522b))
* **scan:** send phone scans to an assistant ([#5776](https://github.com/andymai/gridfinity-layout-tool/issues/5776)) ([e6aa068](https://github.com/andymai/gridfinity-layout-tool/commit/e6aa06897978f8dc210b0923b3f132d899ec4e13))
* **trace:** trace an assistant's photo and send its outlines to the scan ([#5782](https://github.com/andymai/gridfinity-layout-tool/issues/5782)) ([f5a975c](https://github.com/andymai/gridfinity-layout-tool/commit/f5a975c1b98a0c0f96bee1ae6a9599b5fa90cc71))


### Bug Fixes

* **baseplate:** keep corner radius when vertical stack is turned on ([#5789](https://github.com/andymai/gridfinity-layout-tool/issues/5789)) ([e73994b](https://github.com/andymai/gridfinity-layout-tool/commit/e73994bf46e8d06300de5cafe941c4ec6adbb0a4))

## [4.572.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.572.0...gridfinity-layout-tool-v4.572.1) (2026-12-11)


### Bug Fixes

* **api:** ship the bin-files kernel from a real folder ([#5768](https://github.com/andymai/gridfinity-layout-tool/issues/5768)) ([0641e62](https://github.com/andymai/gridfinity-layout-tool/commit/0641e62d81a2f7efc4189a3ede62b3e34247f217))

## [4.572.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.571.0...gridfinity-layout-tool-v4.572.0) (2026-12-11)


### Features

* **bin-designer:** add a Draft profile to Taper walls ([#5763](https://github.com/andymai/gridfinity-layout-tool/issues/5763)) ([7f485fe](https://github.com/andymai/gridfinity-layout-tool/commit/7f485fee7844adf5166a99a9acd336b4942500ac))
* **bin-designer:** point Slant users to the Draft taper ([#5766](https://github.com/andymai/gridfinity-layout-tool/issues/5766)) ([a569c54](https://github.com/andymai/gridfinity-layout-tool/commit/a569c542d3d564db4595b65f1c00f71962834f88))
* **bin-inspector:** lean a placed bin's wall with a Draft taper ([#5764](https://github.com/andymai/gridfinity-layout-tool/issues/5764)) ([d127d9b](https://github.com/andymai/gridfinity-layout-tool/commit/d127d9ba45b4bc484ca7526c8f7c31213e43bfc1))
* **mcp:** give a download link for the baseplate file from baseplate_setup ([#5758](https://github.com/andymai/gridfinity-layout-tool/issues/5758)) ([3fdda91](https://github.com/andymai/gridfinity-layout-tool/commit/3fdda912a847e4d0e7f7de885edc64fb73654263))
* **mcp:** give a download link for the layout ZIP from check_layout ([#5760](https://github.com/andymai/gridfinity-layout-tool/issues/5760)) ([d273514](https://github.com/andymai/gridfinity-layout-tool/commit/d2735140df97e8190a9843d59bce1b5bbf03841f))
* **mcp:** give a download link for the print file from design_bin ([#5756](https://github.com/andymai/gridfinity-layout-tool/issues/5756)) ([e539d81](https://github.com/andymai/gridfinity-layout-tool/commit/e539d81ec834fd23d1df39ab122e7e42a08cef3f))


### Bug Fixes

* **agent:** let design_bin and Ask AI lean a wall at a draft angle ([#5765](https://github.com/andymai/gridfinity-layout-tool/issues/5765)) ([328238c](https://github.com/andymai/gridfinity-layout-tool/commit/328238c6d26a5f3f634d6660858aacdb6ac074db))
* **oauth:** accept a client document that lists none beside a preferred method ([#5762](https://github.com/andymai/gridfinity-layout-tool/issues/5762)) ([0f8e74e](https://github.com/andymai/gridfinity-layout-tool/commit/0f8e74e650e0c87bbcd13250fae240eecf609f57))

## [4.571.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.570.0...gridfinity-layout-tool-v4.571.0) (2026-12-11)


### Features

* **ask-ai:** let Ask AI propose the theme, accent color, UI density and preview background ([#5755](https://github.com/andymai/gridfinity-layout-tool/issues/5755)) ([ee81336](https://github.com/andymai/gridfinity-layout-tool/commit/ee81336c0a4b981db7b3e57a30586fd0853b27e7))
* **bin-designer:** allow bins up to 50 units on a side and 1024 square units in all ([#5732](https://github.com/andymai/gridfinity-layout-tool/issues/5732)) ([d32cd2b](https://github.com/andymai/gridfinity-layout-tool/commit/d32cd2bb9152c9ae7cfd4e700454818e850d6d2c))
* **docs:** count docs page views in PostHog instead of Vercel Web Analytics ([#5744](https://github.com/andymai/gridfinity-layout-tool/issues/5744)) ([5864ab8](https://github.com/andymai/gridfinity-layout-tool/commit/5864ab89fc32f0f252f16d922370aa33231b15a3))
* **factory:** merge main into an agent PR that conflicts with it ([#5740](https://github.com/andymai/gridfinity-layout-tool/issues/5740)) ([ee1fdd9](https://github.com/andymai/gridfinity-layout-tool/commit/ee1fdd9fbf9e3222ce0d540a23842381b6b649c3))
* **factory:** run up to FACTORY_MAX_WORKERS worker runs at one time ([#5739](https://github.com/andymai/gridfinity-layout-tool/issues/5739)) ([04ab281](https://github.com/andymai/gridfinity-layout-tool/commit/04ab281383555606985fe223dd8fc8989c982da0))
* **plan:** keep a bin as given when the plan sets turn to false ([#5746](https://github.com/andymai/gridfinity-layout-tool/issues/5746)) ([19b2f8b](https://github.com/andymai/gridfinity-layout-tool/commit/19b2f8b841f47ae6d332c12fd950b93c439e93f3))
* **preview:** pick a background color for the bin designer and baseplate 3D previews ([#5754](https://github.com/andymai/gridfinity-layout-tool/issues/5754)) ([5602d5e](https://github.com/andymai/gridfinity-layout-tool/commit/5602d5e333e1ff93b3e894126175814e6fb23b68))


### Bug Fixes

* **ask-ai:** close a passed request's turn, so the model reads what it asked before the next question ([#5745](https://github.com/andymai/gridfinity-layout-tool/issues/5745)) ([f016d08](https://github.com/andymai/gridfinity-layout-tool/commit/f016d085d0708cfb245ff0dfa20fc5c4ff2db05d))
* **ask-ai:** read the plan or shared layout on screen, and say that it takes no changes ([#5748](https://github.com/andymai/gridfinity-layout-tool/issues/5748)) ([23dccd8](https://github.com/andymai/gridfinity-layout-tool/commit/23dccd8e41874a4e29bce696a7287ccd4798e2c1))
* **ask-ai:** run /check again on Retry, so the answer reads the tool as it is now ([#5741](https://github.com/andymai/gridfinity-layout-tool/issues/5741)) ([f71e361](https://github.com/andymai/gridfinity-layout-tool/commit/f71e3612dc171d28263ab7b70b48a4259aad6905))
* **ask-ai:** run every app-door request at high effort ([#5743](https://github.com/andymai/gridfinity-layout-tool/issues/5743)) ([9ed5a13](https://github.com/andymai/gridfinity-layout-tool/commit/9ed5a134721623bb53dfd8c60659cb9ef92d542b))
* **baseplate:** keep stacked copies aligned when width and depth are both half-grid ([#5752](https://github.com/andymai/gridfinity-layout-tool/issues/5752)) ([4fe0d3e](https://github.com/andymai/gridfinity-layout-tool/commit/4fe0d3e08f0252ae1ddc9de4b52e4cb47214e6c7)), closes [#5750](https://github.com/andymai/gridfinity-layout-tool/issues/5750)
* **factory:** set the factory gate as a commit status too, so a rerun of another workflow cannot strand it ([#5747](https://github.com/andymai/gridfinity-layout-tool/issues/5747)) ([5cbc650](https://github.com/andymai/gridfinity-layout-tool/commit/5cbc65041298044754c43272544d34a621894ded))


### Performance

* **ask-ai:** keep the shared prompt start in the cache for an hour ([#5738](https://github.com/andymai/gridfinity-layout-tool/issues/5738)) ([c7a9781](https://github.com/andymai/gridfinity-layout-tool/commit/c7a9781ffc55b39b2f458ca3d6b03680732eb792))

## [4.570.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.569.0...gridfinity-layout-tool-v4.570.0) (2026-12-10)


### Features

* **api:** make a bin's print files on the server behind a link that expires ([#5733](https://github.com/andymai/gridfinity-layout-tool/issues/5733)) ([c0446f1](https://github.com/andymai/gridfinity-layout-tool/commit/c0446f1b3f1a3e481d07e5cf4d1b0039946cd4f9))
* **ask-ai:** send one trace for each Ask AI question ([#5716](https://github.com/andymai/gridfinity-layout-tool/issues/5716)) ([a0bb5d9](https://github.com/andymai/gridfinity-layout-tool/commit/a0bb5d94de5797f09dffa6895411a5f83c3c34cc))
* **ask-ai:** sign the trace of a question into the pending envelope ([#5714](https://github.com/andymai/gridfinity-layout-tool/issues/5714)) ([f4594bd](https://github.com/andymai/gridfinity-layout-tool/commit/f4594bd9b9b66c2bad3b0813b9bc25b2c3987903))
* **bin-inspector:** set selected bins to one height ([#5729](https://github.com/andymai/gridfinity-layout-tool/issues/5729)) ([0c2323f](https://github.com/andymai/gridfinity-layout-tool/commit/0c2323f21c483dd852983ed919ec52fac7acb05b))


### Bug Fixes

* **factory:** stop a task whose PR closes without a merge ([#5721](https://github.com/andymai/gridfinity-layout-tool/issues/5721)) ([8c3f122](https://github.com/andymai/gridfinity-layout-tool/commit/8c3f12230573bac850566913e72b742e94660bf7))
* **factory:** tell the worker how to start commands, and allow the check tools through pnpm exec ([#5713](https://github.com/andymai/gridfinity-layout-tool/issues/5713)) ([f776656](https://github.com/andymai/gridfinity-layout-tool/commit/f7766560e93dbe3eaeac52675de72d0b469f7799))
* **factory:** triage a report again when the answer fails a check ([#5725](https://github.com/andymai/gridfinity-layout-tool/issues/5725)) ([5556384](https://github.com/andymai/gridfinity-layout-tool/commit/55563848a44136cddb55f5345c8685080114c159))


### Performance

* **ask-ai:** answer on Sonnet 5.5 ([#5710](https://github.com/andymai/gridfinity-layout-tool/issues/5710)) ([61943ef](https://github.com/andymai/gridfinity-layout-tool/commit/61943ef2d6b3c7023bcb7b45ba52aab1d22b8bd9))
* **generation:** build the export socket from one holed foot of each kind ([#5719](https://github.com/andymai/gridfinity-layout-tool/issues/5719)) ([b9850fa](https://github.com/andymai/gridfinity-layout-tool/commit/b9850fae064ee850327095ac45fb3bfc99ee146f))
* **generation:** make the export fuse and mesh of a large bin cheaper ([#5720](https://github.com/andymai/gridfinity-layout-tool/issues/5720)) ([034e104](https://github.com/andymai/gridfinity-layout-tool/commit/034e1049a226ff618e39c47b5d644e114f9f08aa))
* **generation:** mesh one foot of each kind for the preview socket ([#5715](https://github.com/andymai/gridfinity-layout-tool/issues/5715)) ([11e9d28](https://github.com/andymai/gridfinity-layout-tool/commit/11e9d287d96923e0b985fabc3c4f1aa80750b706))

## [4.569.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.568.0...gridfinity-layout-tool-v4.569.0) (2026-12-10)


### Features

* **ask-ai:** link bins to a design from a layout change ([#5706](https://github.com/andymai/gridfinity-layout-tool/issues/5706)) ([c446e82](https://github.com/andymai/gridfinity-layout-tool/commit/c446e8274012e5fe680dc5a3d12035a14a0373b5))
* **ask-ai:** open the tool that a proposed change is for ([#5702](https://github.com/andymai/gridfinity-layout-tool/issues/5702)) ([9eb9d24](https://github.com/andymai/gridfinity-layout-tool/commit/9eb9d245d5545c1198e27ac1fe273942917b3bed))
* **factory:** hold a queued task while an issue it depends on is open ([#5704](https://github.com/andymai/gridfinity-layout-tool/issues/5704)) ([7cbf2aa](https://github.com/andymai/gridfinity-layout-tool/commit/7cbf2aa62de8276c9d2a477722a8bdc30380e9fd))
* **factory:** post a weekly report of factory work and what waits for a maintainer ([#5699](https://github.com/andymai/gridfinity-layout-tool/issues/5699)) ([d12f87b](https://github.com/andymai/gridfinity-layout-tool/commit/d12f87bfa84e6a7330a117a10080242a78ecdf8d))
* **factory:** wake the dispatcher and the gate at their deadlines with a timer ([#5697](https://github.com/andymai/gridfinity-layout-tool/issues/5697)) ([8cc7159](https://github.com/andymai/gridfinity-layout-tool/commit/8cc7159aa561557193864c1ebb1f98ef51fe047c))

## [4.568.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.567.0...gridfinity-layout-tool-v4.568.0) (2026-12-10)


### Features

* **factory:** add the factory gate, auto-merge, and fix rounds ([#5689](https://github.com/andymai/gridfinity-layout-tool/issues/5689)) ([2de129c](https://github.com/andymai/gridfinity-layout-tool/commit/2de129c403b0f58bbb93040749cbdacdd2ddce4a))
* **factory:** triage outside reports into tasks that wait for approval ([#5690](https://github.com/andymai/gridfinity-layout-tool/issues/5690)) ([520758b](https://github.com/andymai/gridfinity-layout-tool/commit/520758b2f126c251375900a180c4e6d5e590eed0))


### Bug Fixes

* **docs:** write the doc budget in the formatter's style ([#5683](https://github.com/andymai/gridfinity-layout-tool/issues/5683)) ([1ecbe45](https://github.com/andymai/gridfinity-layout-tool/commit/1ecbe453005b7582fb2c8925cc4fc6e3eeee281e))
* **factory:** allow workspace edits through an allow rule ([#5678](https://github.com/andymai/gridfinity-layout-tool/issues/5678)) ([a0aa9cc](https://github.com/andymai/gridfinity-layout-tool/commit/a0aa9cc5e2f750c3938d963eb1b68dd7d717e3a6))
* **factory:** close the issue once in a factory PR body ([#5687](https://github.com/andymai/gridfinity-layout-tool/issues/5687)) ([fa5dc97](https://github.com/andymai/gridfinity-layout-tool/commit/fa5dc9756aae6ab204de1269bfb156bda57d2c59))
* **factory:** give the worker agent explicit permissions ([#5677](https://github.com/andymai/gridfinity-layout-tool/issues/5677)) ([d2266ea](https://github.com/andymai/gridfinity-layout-tool/commit/d2266eae121833ecc406e79d1b3d4129859caaad))
* **factory:** let dispatched runs reach the agent, and start a new task in the run that queued it ([#5694](https://github.com/andymai/gridfinity-layout-tool/issues/5694)) ([64b8d19](https://github.com/andymai/gridfinity-layout-tool/commit/64b8d19482f3aad5f815fe847d34103384024371))
* **factory:** run the worker on its own ref ([#5682](https://github.com/andymai/gridfinity-layout-tool/issues/5682)) ([13bfacb](https://github.com/andymai/gridfinity-layout-tool/commit/13bfacb6117dbae7e4bd55af742748da5c97c94b))
* **factory:** set the publish folder where the runner context is valid ([#5676](https://github.com/andymai/gridfinity-layout-tool/issues/5676)) ([5725422](https://github.com/andymai/gridfinity-layout-tool/commit/5725422cda748d48b6c9cb5edb90bec9dd735017))
* **mcp:** tell clients that the tool lists do not change ([#5679](https://github.com/andymai/gridfinity-layout-tool/issues/5679)) ([cf860e7](https://github.com/andymai/gridfinity-layout-tool/commit/cf860e7623e189095da43b819200fe6af116faed))


### Performance

* **build:** load the designer's shared code as three files ([#5688](https://github.com/andymai/gridfinity-layout-tool/issues/5688)) ([9e57d5f](https://github.com/andymai/gridfinity-layout-tool/commit/9e57d5f73470dc36cb224702d8e8a4dcc2faaaac))

## [4.567.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.566.0...gridfinity-layout-tool-v4.567.0) (2026-12-09)


### Features

* **ask-ai:** take Ask AI out of Labs ([#5655](https://github.com/andymai/gridfinity-layout-tool/issues/5655)) ([b5f8b56](https://github.com/andymai/gridfinity-layout-tool/commit/b5f8b56559967cc4eaf67b9d8064b161a4170f9d))

## [4.566.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.565.0...gridfinity-layout-tool-v4.566.0) (2026-12-09)


### Features

* **ask-ai:** add a command menu to Ask AI in the docs ([#5645](https://github.com/andymai/gridfinity-layout-tool/issues/5645)) ([39b833f](https://github.com/andymai/gridfinity-layout-tool/commit/39b833fec634318446fd6c5d3bb7f4df005d9929))
* **ask-ai:** add a Show Ask AI switch to Settings ([#5629](https://github.com/andymai/gridfinity-layout-tool/issues/5629)) ([d44535b](https://github.com/andymai/gridfinity-layout-tool/commit/d44535b53375234fd0bae1f36a7530827c6edc51))
* **ask-ai:** add a title op that names a chat from its first signed turn ([#5643](https://github.com/andymai/gridfinity-layout-tool/issues/5643)) ([24dfa0f](https://github.com/andymai/gridfinity-layout-tool/commit/24dfa0f20fb3bba39139f0f73c51c42f52718062))
* **ask-ai:** add an Ask AI link to warnings and failed checks ([#5621](https://github.com/andymai/gridfinity-layout-tool/issues/5621)) ([1877fa5](https://github.com/andymai/gridfinity-layout-tool/commit/1877fa552c66fb0fcc06ebb196f777a0784a3ac2))
* **ask-ai:** add the chat history store, and end the open chat with Clear all data ([#5638](https://github.com/andymai/gridfinity-layout-tool/issues/5638)) ([56a44d1](https://github.com/andymai/gridfinity-layout-tool/commit/56a44d16d4c75da7c79274f292f253e84906123d))
* **ask-ai:** ask what was wrong after a thumbs down ([#5627](https://github.com/andymai/gridfinity-layout-tool/issues/5627)) ([3738eda](https://github.com/andymai/gridfinity-layout-tool/commit/3738eda87681d1a6de738078fc0b2339101e8e85))
* **ask-ai:** cut a pocket with the outline of a tool from a photo ([#5648](https://github.com/andymai/gridfinity-layout-tool/issues/5648)) ([671065a](https://github.com/andymai/gridfinity-layout-tool/commit/671065accb91ad6871f4c170372f4af714091136))
* **ask-ai:** dock Ask AI beside the work at every desktop width ([#5619](https://github.com/andymai/gridfinity-layout-tool/issues/5619)) ([c4e487c](https://github.com/andymai/gridfinity-layout-tool/commit/c4e487ccc351d49ed4a33d765284d429824bb9ff))
* **ask-ai:** fit the starters to the state of the tool ([#5626](https://github.com/andymai/gridfinity-layout-tool/issues/5626)) ([c576e15](https://github.com/andymai/gridfinity-layout-tool/commit/c576e1579a20500d675979d17b4d49ab4dd220e8))
* **ask-ai:** give each saved chat a short title after its first answer ([#5644](https://github.com/andymai/gridfinity-layout-tool/issues/5644)) ([41f29c8](https://github.com/andymai/gridfinity-layout-tool/commit/41f29c8356bcdb7c8ceff52e676cfd41cfa533b5))
* **ask-ai:** limit each maker's questions for one day, and say when Ask AI is back ([#5628](https://github.com/andymai/gridfinity-layout-tool/issues/5628)) ([34677b1](https://github.com/andymai/gridfinity-layout-tool/commit/34677b1d1b704be01befe66a91463e46e500b6ef))
* **ask-ai:** list the saved chats under the chat title ([#5640](https://github.com/andymai/gridfinity-layout-tool/issues/5640)) ([2da62e6](https://github.com/andymai/gridfinity-layout-tool/commit/2da62e62f041e25e6b90c69b22b6925d28f2d52c))
* **ask-ai:** measure the tools in a sent photo, on the device ([#5646](https://github.com/andymai/gridfinity-layout-tool/issues/5646)) ([6f8742f](https://github.com/andymai/gridfinity-layout-tool/commit/6f8742fb792a351993bac824ffa88eb3e892062f))
* **ask-ai:** open a saved chat in the session, and delete chats from the history ([#5639](https://github.com/andymai/gridfinity-layout-tool/issues/5639)) ([f87b16c](https://github.com/andymai/gridfinity-layout-tool/commit/f87b16cc994ff9a5b8d6953dd2dc5bc694216886))
* **ask-ai:** open Ask AI from the palette, the More menu and Help ([#5620](https://github.com/andymai/gridfinity-layout-tool/issues/5620)) ([804cda0](https://github.com/andymai/gridfinity-layout-tool/commit/804cda0c5e6a218125f66e640fa76365502598d6))
* **ask-ai:** polish the answers, the notices and the question field ([#5624](https://github.com/andymai/gridfinity-layout-tool/issues/5624)) ([0400518](https://github.com/andymai/gridfinity-layout-tool/commit/0400518c3ceada0fec8cad4c2eabaa53a9d8d368))
* **ask-ai:** show a proposed layout change on the grid as ghost bins ([#5635](https://github.com/andymai/gridfinity-layout-tool/issues/5635)) ([3ded2ab](https://github.com/andymai/gridfinity-layout-tool/commit/3ded2ab8cdc01cbc06e2101863385fd05cace35e))
* **ask-ai:** take a tool scan to Ask AI with the outlines that the maker kept ([#5650](https://github.com/andymai/gridfinity-layout-tool/issues/5650)) ([c98253d](https://github.com/andymai/gridfinity-layout-tool/commit/c98253d7bc0adb7db7ced735b4738c30e15e1849))
* **ask-ai:** trace a sent photo on the GPU server for a maker who allows it ([#5649](https://github.com/andymai/gridfinity-layout-tool/issues/5649)) ([5af5836](https://github.com/andymai/gridfinity-layout-tool/commit/5af58368d209d66eac0fd1d153923bc2c58d43d2))
* **bin-designer:** use an STL imprint as an outline ([#5632](https://github.com/andymai/gridfinity-layout-tool/issues/5632)) ([7e9e102](https://github.com/andymai/gridfinity-layout-tool/commit/7e9e10254bf692eda06c8bcf8fd22f4fbf4df433))
* **shell:** show every header link in the bar while it has room ([#5658](https://github.com/andymai/gridfinity-layout-tool/issues/5658)) ([3c64555](https://github.com/andymai/gridfinity-layout-tool/commit/3c64555950b22355635121e6cbe222a98c87a3e2))


### Bug Fixes

* **a11y:** keep Tab off the results list of a settings search ([#5671](https://github.com/andymai/gridfinity-layout-tool/issues/5671)) ([9eea4fe](https://github.com/andymai/gridfinity-layout-tool/commit/9eea4fe5749ea09256bf1896e822e633cab0aa49))
* **analytics:** drop the abort of work that nothing waits for ([#5631](https://github.com/andymai/gridfinity-layout-tool/issues/5631)) ([9c6c790](https://github.com/andymai/gridfinity-layout-tool/commit/9c6c7901af964112b656a644bb5ca5384efbf425))
* **ask-ai:** keep a card that asks whole in view ([#5664](https://github.com/andymai/gridfinity-layout-tool/issues/5664)) ([2d552db](https://github.com/andymai/gridfinity-layout-tool/commit/2d552dbf65be168f3f7b0cc56848f4a1301739d7))
* **ask-ai:** keep the answers of two tabs that go on with one saved chat ([#5642](https://github.com/andymai/gridfinity-layout-tool/issues/5642)) ([51fc904](https://github.com/andymai/gridfinity-layout-tool/commit/51fc90481f963ebfccbe7a5099ac92be700f4d92))
* **ask-ai:** make /check see shaped cutout groups, bins larger than the bed, and keep-apart overlaps ([#5630](https://github.com/andymai/gridfinity-layout-tool/issues/5630)) ([5dd8eda](https://github.com/andymai/gridfinity-layout-tool/commit/5dd8eda3b05488bfddf207892ac18a296928d1d3))
* **ask-ai:** make the choice when the maker says do it for me ([#5670](https://github.com/andymai/gridfinity-layout-tool/issues/5670)) ([6eb5d47](https://github.com/andymai/gridfinity-layout-tool/commit/6eb5d47952051106147778eaae02be981bbc4e99))
* **ask-ai:** name each setting on a change card in plain words ([#5654](https://github.com/andymai/gridfinity-layout-tool/issues/5654)) ([512c011](https://github.com/andymai/gridfinity-layout-tool/commit/512c011276344b859b449984b6fd266d09f1bc54))
* **ask-ai:** refuse a pocket that reaches past the floor, with the bin size that holds it ([#5651](https://github.com/andymai/gridfinity-layout-tool/issues/5651)) ([1a6614e](https://github.com/andymai/gridfinity-layout-tool/commit/1a6614ed244df85382801f4bb723128be9f1d8ac))
* **ask-ai:** say in the plan card what Open as preview does ([#5669](https://github.com/andymai/gridfinity-layout-tool/issues/5669)) ([1f2c226](https://github.com/andymai/gridfinity-layout-tool/commit/1f2c22603e5bf9620e6d8436d4d289aa4602d6bf))
* **ask-ai:** say on the read card that the permission covers other data ([#5668](https://github.com/andymai/gridfinity-layout-tool/issues/5668)) ([80dfca6](https://github.com/andymai/gridfinity-layout-tool/commit/80dfca6666a60f6ce0364478ae6ea327cf0051a6))
* **ask-ai:** say that Ask AI read the printer settings, not the layout ([#5662](https://github.com/andymai/gridfinity-layout-tool/issues/5662)) ([7d153a5](https://github.com/andymai/gridfinity-layout-tool/commit/7d153a5e3e95a893f2bfb4677e67d391f0d9a236))
* **ask-ai:** say when a manual compaction fails, and give the command back ([#5647](https://github.com/andymai/gridfinity-layout-tool/issues/5647)) ([574653b](https://github.com/andymai/gridfinity-layout-tool/commit/574653bbc7eada1f86a96ed56c07afc6ab6bfe3b))
* **ask-ai:** show a new answer whole, or from its question when it is tall ([#5660](https://github.com/andymai/gridfinity-layout-tool/issues/5660)) ([5ee8823](https://github.com/andymai/gridfinity-layout-tool/commit/5ee8823ed3ef56bf17360a0e40bd9ce7e75ee428))
* **ask-ai:** show a question that the maker sends from further up the chat ([#5657](https://github.com/andymai/gridfinity-layout-tool/issues/5657)) ([7ae762a](https://github.com/andymai/gridfinity-layout-tool/commit/7ae762adba582d06b467d299c33540cd10a317eb))
* **ask-ai:** show the row of each change again after a reload, and in a chat from the history ([#5641](https://github.com/andymai/gridfinity-layout-tool/issues/5641)) ([22df3cc](https://github.com/andymai/gridfinity-layout-tool/commit/22df3cc031d8cfd5983073e3bc09f1e04692aba7))
* **ask-ai:** stop a /smooth cleanup that finds no fit, and clean the combs that it refused ([#5633](https://github.com/andymai/gridfinity-layout-tool/issues/5633)) ([99fb76f](https://github.com/andymai/gridfinity-layout-tool/commit/99fb76f1a1fcde178d60f80ba5da2af8e2a9ea82))
* **bin-designer:** keep the wall thickness beside a short finger scoop ([#5618](https://github.com/andymai/gridfinity-layout-tool/issues/5618)) ([a95c38c](https://github.com/andymai/gridfinity-layout-tool/commit/a95c38cbe46dc7cf6d34664c9c5953498c7f2d0b))
* **design-system:** hide a tooltip after a click on its button ([#5667](https://github.com/andymai/gridfinity-layout-tool/issues/5667)) ([39d9819](https://github.com/andymai/gridfinity-layout-tool/commit/39d98195385edf01eb18f6029df75cfc2203f818))
* **layout:** keep the grid toolbar on one line when its controls do not fit ([#5636](https://github.com/andymai/gridfinity-layout-tool/issues/5636)) ([ded2cdd](https://github.com/andymai/gridfinity-layout-tool/commit/ded2cdd70cc2ff7730c81a075cb1b1a756bb889c))
* **layout:** mark a slanted bin that is too large for the bed as one piece, not as a split ([#5634](https://github.com/andymai/gridfinity-layout-tool/issues/5634)) ([c89f8ce](https://github.com/andymai/gridfinity-layout-tool/commit/c89f8ce4591230ff3727a1d15a481f93ab699d9e))
* **plan:** write a long bin name on two lines of the plan map ([#5665](https://github.com/andymai/gridfinity-layout-tool/issues/5665)) ([49b838f](https://github.com/andymai/gridfinity-layout-tool/commit/49b838f9756c7161a7f4d1cb729cd83bebea0b44))
* **shell:** fit the phone headers with Ask AI in the bar ([#5663](https://github.com/andymai/gridfinity-layout-tool/issues/5663)) ([66cded9](https://github.com/andymai/gridfinity-layout-tool/commit/66cded9bfddf3d4aee3859503bcb314428c93f8f))
* **ui:** close the name field when Enter commits a rename ([#5659](https://github.com/andymai/gridfinity-layout-tool/issues/5659)) ([e619212](https://github.com/andymai/gridfinity-layout-tool/commit/e619212f4702254fb3b62f86e7c650c5002e51ff))
* **ui:** show a confirm dialog above the dialog that opens it ([#5637](https://github.com/andymai/gridfinity-layout-tool/issues/5637)) ([5fb1f7c](https://github.com/andymai/gridfinity-layout-tool/commit/5fb1f7c2ab3576560297fbcd80da9772b4cb83f5))

## [4.565.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.564.0...gridfinity-layout-tool-v4.565.0) (2026-12-08)


### Features

* **api:** let the signed-in maker list the kept versions and restore one ([#5600](https://github.com/andymai/gridfinity-layout-tool/issues/5600)) ([2eb7341](https://github.com/andymai/gridfinity-layout-tool/commit/2eb7341386ad83a24f195c7e99321007980628d0))
* **ask-ai:** state the assumption behind a size, and read no docs for a message with no question ([#5539](https://github.com/andymai/gridfinity-layout-tool/issues/5539)) ([7f29c36](https://github.com/andymai/gridfinity-layout-tool/commit/7f29c368e742c5d0f139ebb4e725c87b63f708af))
* **bin-designer:** cut an oversized bin along grid lines ([#5598](https://github.com/andymai/gridfinity-layout-tool/issues/5598)) [deploy] ([865fcdb](https://github.com/andymai/gridfinity-layout-tool/commit/865fcdb3d0c362c566e9115141d894f80c60133c))
* **bin-designer:** explain the equal-piece fallback, and scenario-test grid-line splits ([#5599](https://github.com/andymai/gridfinity-layout-tool/issues/5599)) ([80af089](https://github.com/andymai/gridfinity-layout-tool/commit/80af0898d82b745eea4372c09879c5a8f6a4af5b))
* **connect:** list an assistant's pending proposals in the account settings ([#5575](https://github.com/andymai/gridfinity-layout-tool/issues/5575)) ([4d8065e](https://github.com/andymai/gridfinity-layout-tool/commit/4d8065e86608619b43b37a80053326214ec32c04))
* **connect:** list the changes of assistants in the account settings, each with Restore ([#5602](https://github.com/andymai/gridfinity-layout-tool/issues/5602)) ([560dd72](https://github.com/andymai/gridfinity-layout-tool/commit/560dd7278ca7a8c31b9e68340b695977b0ee7287))
* **connect:** review and apply an assistant's bin design proposal ([#5577](https://github.com/andymai/gridfinity-layout-tool/issues/5577)) ([231f649](https://github.com/andymai/gridfinity-layout-tool/commit/231f649ecc836844227981c4c495b606b5e4fcc7))
* **connect:** review and apply an assistant's layout proposal ([#5576](https://github.com/andymai/gridfinity-layout-tool/issues/5576)) ([e4df256](https://github.com/andymai/gridfinity-layout-tool/commit/e4df256c36e9058019e32c9fd10d471d4f8aa955))
* **layout:** draw and count grid-line splits the way the layout export cuts them ([#5601](https://github.com/andymai/gridfinity-layout-tool/issues/5601)) ([36245a5](https://github.com/andymai/gridfinity-layout-tool/commit/36245a5502823c262f47d879729a453715318903))
* **mcp:** add a store for the copies kept before an assistant's writes ([#5587](https://github.com/andymai/gridfinity-layout-tool/issues/5587)) ([3643e7a](https://github.com/andymai/gridfinity-layout-tool/commit/3643e7a4ff26d6d2e3896647d58a28daa9a261bd))
* **mcp:** add apply_changes, which changes a saved layout for a grant with library:edit ([#5588](https://github.com/andymai/gridfinity-layout-tool/issues/5588)) ([115b7d9](https://github.com/andymai/gridfinity-layout-tool/commit/115b7d97ebbb7e330b818810797155a7e28603e7))
* **mcp:** add delete_layout, and a restore that brings a deleted item back ([#5593](https://github.com/andymai/gridfinity-layout-tool/issues/5593)) ([a7eb69b](https://github.com/andymai/gridfinity-layout-tool/commit/a7eb69bf5e0bbe400d752909901e27f29142b096))
* **mcp:** add list_my_folders, and name the folder of each listed layout ([#5596](https://github.com/andymai/gridfinity-layout-tool/issues/5596)) ([84c418a](https://github.com/andymai/gridfinity-layout-tool/commit/84c418add1e6f17605543078fea8d935ca1169a1))
* **mcp:** add list_versions and restore_version for a grant with library:edit ([#5589](https://github.com/andymai/gridfinity-layout-tool/issues/5589)) ([902e3bb](https://github.com/andymai/gridfinity-layout-tool/commit/902e3bbaac2d87383f1d568c2d1d1ffa29320c64))
* **mcp:** add move_layout, which files a saved layout in a folder ([#5597](https://github.com/andymai/gridfinity-layout-tool/issues/5597)) ([6ed4334](https://github.com/andymai/gridfinity-layout-tool/commit/6ed433450e468ec063b5db833d9679a548fbf8b8))
* **mcp:** add rename_item and tag_design for a grant with library:edit ([#5590](https://github.com/andymai/gridfinity-layout-tool/issues/5590)) ([4dfb8a0](https://github.com/andymai/gridfinity-layout-tool/commit/4dfb8a091a7fafe8e1a5c7b6dc84d24f122c24a3))
* **mcp:** add the account endpoint that needs a token, behind the switch ([#5563](https://github.com/andymai/gridfinity-layout-tool/issues/5563)) ([80f6fc1](https://github.com/andymai/gridfinity-layout-tool/commit/80f6fc1da7b49c9fca49fc16de6029d914c35bab))
* **mcp:** add, change and arrange pockets in design_bin ([#5543](https://github.com/andymai/gridfinity-layout-tool/issues/5543)) ([4e5886d](https://github.com/andymai/gridfinity-layout-tool/commit/4e5886ddecd389e894d37635404fe6c4c8d97407))
* **mcp:** answer a tool call that needs more access with a scope challenge ([#5605](https://github.com/andymai/gridfinity-layout-tool/issues/5605)) ([cbbb9a5](https://github.com/andymai/gridfinity-layout-tool/commit/cbbb9a50b9dd6c69a36422321d6924129da0e0e4))
* **mcp:** apply the editor's pocket fix and clean an outline in design_bin ([#5545](https://github.com/andymai/gridfinity-layout-tool/issues/5545)) ([4d7dea8](https://github.com/andymai/gridfinity-layout-tool/commit/4d7dea8e63d9b3ed5c2b0266e17fe9360868dc51))
* **mcp:** change the count of sides of a polygon pocket ([#5555](https://github.com/andymai/gridfinity-layout-tool/issues/5555)) ([374d6c3](https://github.com/andymai/gridfinity-layout-tool/commit/374d6c39a252e2c26806719f67f4473918152669))
* **mcp:** check a whole layout file and give a link to it ([#5558](https://github.com/andymai/gridfinity-layout-tool/issues/5558)) ([40c90a9](https://github.com/andymai/gridfinity-layout-tool/commit/40c90a9b09e13a07cf92d0917755cf892b67ab2c))
* **mcp:** cut a pocket from an outline of points or SVG path data ([#5544](https://github.com/andymai/gridfinity-layout-tool/issues/5544)) ([b27d2d7](https://github.com/andymai/gridfinity-layout-tool/commit/b27d2d7f93c50031b84f844c37a4fb0820932e54))
* **mcp:** cut the two sides of a line across a pocket to two depths in design_bin ([#5553](https://github.com/andymai/gridfinity-layout-tool/issues/5553)) ([f905dfe](https://github.com/andymai/gridfinity-layout-tool/commit/f905dfe50896395c864441267ce0ce8a89ffcd9a))
* **mcp:** design several bins in one call ([#5561](https://github.com/andymai/gridfinity-layout-tool/issues/5561)) ([744a7a5](https://github.com/andymai/gridfinity-layout-tool/commit/744a7a59b5ddab260da3a16a8fb6b464dca180e4))
* **mcp:** give a design link that opens the export dialog ([#5556](https://github.com/andymai/gridfinity-layout-tool/issues/5556)) ([2355641](https://github.com/andymai/gridfinity-layout-tool/commit/2355641bc986a31830b4824da70f52529d15713b))
* **mcp:** name each copy of a repeat in design_bin ([#5554](https://github.com/andymai/gridfinity-layout-tool/issues/5554)) ([3bb4746](https://github.com/andymai/gridfinity-layout-tool/commit/3bb4746b1940ff32cd7e2a764caff72dee36aa6d))
* **mcp:** open the walls of the bin beside a pocket in design_bin ([#5552](https://github.com/andymai/gridfinity-layout-tool/issues/5552)) ([7be0d51](https://github.com/andymai/gridfinity-layout-tool/commit/7be0d51b1bb38bc70ab5ae3e32fac1ce522ee7c9))
* **mcp:** place a finger cut beside a pocket in design_bin ([#5550](https://github.com/andymai/gridfinity-layout-tool/issues/5550)) ([e7601b9](https://github.com/andymai/gridfinity-layout-tool/commit/e7601b99e5f770f384d4398fc627a3171627cd26))
* **mcp:** plan the drawers of a cabinet or trolley in one call ([#5560](https://github.com/andymai/gridfinity-layout-tool/issues/5560)) ([a33c784](https://github.com/andymai/gridfinity-layout-tool/commit/a33c7846f3e082b9d958d3889f5c0f85f558e7d6))
* **mcp:** propose changes to a saved bin design for the maker to apply ([#5573](https://github.com/andymai/gridfinity-layout-tool/issues/5573)) ([a2fcb9a](https://github.com/andymai/gridfinity-layout-tool/commit/a2fcb9a84d9a59f7ada7dd6d944a95196e3c8204))
* **mcp:** propose changes to a saved layout for the maker to apply ([#5572](https://github.com/andymai/gridfinity-layout-tool/issues/5572)) ([eb7d84a](https://github.com/andymai/gridfinity-layout-tool/commit/eb7d84a6df9c942ad5c02604ef5b06abae49092f))
* **mcp:** read a maker's saved bin designs through the account endpoint ([#5567](https://github.com/andymai/gridfinity-layout-tool/issues/5567)) ([edc5d03](https://github.com/andymai/gridfinity-layout-tool/commit/edc5d0315c917848345dde0508cd34c06460c942))
* **mcp:** read a maker's saved layouts through the account endpoint ([#5566](https://github.com/andymai/gridfinity-layout-tool/issues/5566)) ([585a167](https://github.com/andymai/gridfinity-layout-tool/commit/585a16776cd46852a9f2ece062a313f4c5a6162e))
* **mcp:** read the baseplate of a saved layout through the account endpoint ([#5568](https://github.com/andymai/gridfinity-layout-tool/issues/5568)) ([bf0a876](https://github.com/andymai/gridfinity-layout-tool/commit/bf0a8762598ba3f1428dfefa5d77b59b9aabaf22))
* **mcp:** repeat a pocket in rows, columns or a ring in design_bin ([#5548](https://github.com/andymai/gridfinity-layout-tool/issues/5548)) ([0aab8aa](https://github.com/andymai/gridfinity-layout-tool/commit/0aab8aa0e322053b4257d8ac5cf410f00d1a6ed2))
* **mcp:** report the stack height of a plan against the drawer ([#5559](https://github.com/andymai/gridfinity-layout-tool/issues/5559)) ([74276c7](https://github.com/andymai/gridfinity-layout-tool/commit/74276c7ff97ac91b1939aa69dd0469e520f3178e))
* **mcp:** run the pocket checks in design_bin ([#5542](https://github.com/andymai/gridfinity-layout-tool/issues/5542)) ([d54630c](https://github.com/andymai/gridfinity-layout-tool/commit/d54630c6a14555339bc4c35ae5ad261eccb9c846))
* **mcp:** save a bin design to the account as a new design ([#5570](https://github.com/andymai/gridfinity-layout-tool/issues/5570)) ([d8df5a4](https://github.com/andymai/gridfinity-layout-tool/commit/d8df5a45da51b15d70e066c7371caf3f2fe523ad))
* **mcp:** save a planned drawer to the account as a new layout ([#5569](https://github.com/andymai/gridfinity-layout-tool/issues/5569)) ([1b5258f](https://github.com/andymai/gridfinity-layout-tool/commit/1b5258fe5104eb4ab0f51faaaf3e9d7286de325c))
* **mcp:** scoop the floor of a pocket and make a rectangle a cradle in design_bin ([#5551](https://github.com/andymai/gridfinity-layout-tool/issues/5551)) ([3a8194d](https://github.com/andymai/gridfinity-layout-tool/commit/3a8194d1a4077a20ebdb0d8a1ca4c25ac3494cb7))
* **mcp:** set the depth mode, the floor and the lean of a pocket in design_bin ([#5547](https://github.com/andymai/gridfinity-layout-tool/issues/5547)) ([a0465f3](https://github.com/andymai/gridfinity-layout-tool/commit/a0465f33e4476cd5f198d1bcf3d7ea69f7d8e2ff))
* **mcp:** set the fit and edge options of a pocket in design_bin ([#5546](https://github.com/andymai/gridfinity-layout-tool/issues/5546)) ([e2ba744](https://github.com/andymai/gridfinity-layout-tool/commit/e2ba744dc6105d8a68900e2246f9aff48ff2e134))
* **mcp:** tell a signed-in assistant that the app's settings stay on the device ([#5606](https://github.com/andymai/gridfinity-layout-tool/issues/5606)) ([4753ece](https://github.com/andymai/gridfinity-layout-tool/commit/4753ece03b68ef4f24cc23a3d4b5250743201b78))
* **mcp:** tell a signed-in assistant what its grant can do, and keep the summary of a change ([#5595](https://github.com/andymai/gridfinity-layout-tool/issues/5595)) ([341313b](https://github.com/andymai/gridfinity-layout-tool/commit/341313b3864fd49213d421e075948ef4777d68b0))
* **oauth:** add a library:edit scope that the maker turns on at consent ([#5586](https://github.com/andymai/gridfinity-layout-tool/issues/5586)) ([30d27b6](https://github.com/andymai/gridfinity-layout-tool/commit/30d27b64e25fde7d72dfe5c2e6c547423f5353ec))
* **oauth:** add a staff stage to account access for assistants ([#5578](https://github.com/andymai/gridfinity-layout-tool/issues/5578)) ([19d400a](https://github.com/andymai/gridfinity-layout-tool/commit/19d400a4ac9ed20802133228acef4b5198ffbd6f))
* **oauth:** add the endpoint that lists and decides an assistant's proposals ([#5574](https://github.com/andymai/gridfinity-layout-tool/issues/5574)) ([d1ebb33](https://github.com/andymai/gridfinity-layout-tool/commit/d1ebb33ece1e345d2d9cc5c50a7d88ac511ca7dc))
* **oauth:** add the endpoint that lists and ends an assistant's access ([#5535](https://github.com/andymai/gridfinity-layout-tool/issues/5535)) ([0142f8f](https://github.com/andymai/gridfinity-layout-tool/commit/0142f8f9d413b60aa9e971a1690fb6944b6f7059))
* **oauth:** list connected assistants in the account settings ([#5562](https://github.com/andymai/gridfinity-layout-tool/issues/5562)) ([1232313](https://github.com/andymai/gridfinity-layout-tool/commit/1232313527919ffc66ba8cda917b2c4cd510d630))
* **scan:** give the phone capture screen three short steps ([#5581](https://github.com/andymai/gridfinity-layout-tool/issues/5581)) ([1836eab](https://github.com/andymai/gridfinity-layout-tool/commit/1836eab30823716ce6a364324e11e13c57e25c21))
* **scan:** put the photo first on the phone review and ask for one length ([#5580](https://github.com/andymai/gridfinity-layout-tool/issues/5580)) ([422e624](https://github.com/andymai/gridfinity-layout-tool/commit/422e6240ea63710d0256ed43c0609c8e342b9748))
* **scan:** show a scan on the bin floor before it becomes cutouts ([#5583](https://github.com/andymai/gridfinity-layout-tool/issues/5583)) ([74dafae](https://github.com/andymai/gridfinity-layout-tool/commit/74dafaed8594a6addc0430922c3d6ef3c15e2fa5))
* **scan:** show the GPU server trace in a full-width band ([#5579](https://github.com/andymai/gridfinity-layout-tool/issues/5579)) ([d878c7d](https://github.com/andymai/gridfinity-layout-tool/commit/d878c7d110e99871229f64303e5eb437617635e1))
* **scan:** show the phone's steps live in the scan dialog ([#5582](https://github.com/andymai/gridfinity-layout-tool/issues/5582)) ([ff2a073](https://github.com/andymai/gridfinity-layout-tool/commit/ff2a073cbd44d5d113b35e7065fbfe2c3b00bf3f))
* **settings:** choose how oversized bins split, for the app and per design ([#5603](https://github.com/andymai/gridfinity-layout-tool/issues/5603)) ([9db89bb](https://github.com/andymai/gridfinity-layout-tool/commit/9db89bb406f6a8cdb71b79572b354d740299bcb4))
* **share:** open a layout file from a #layout= link ([#5557](https://github.com/andymai/gridfinity-layout-tool/issues/5557)) ([1109b60](https://github.com/andymai/gridfinity-layout-tool/commit/1109b60ad785d8275f7d457272953c8bd21bfb29))
* **sync:** sync the print settings and the default print bed with the account ([#5607](https://github.com/andymai/gridfinity-layout-tool/issues/5607)) ([ee29e0d](https://github.com/andymai/gridfinity-layout-tool/commit/ee29e0db663744135c891c98c8d0cbf424fa8846))
* **whats-new:** add an entry for the phone scan redesign ([#5585](https://github.com/andymai/gridfinity-layout-tool/issues/5585)) ([7c1cad9](https://github.com/andymai/gridfinity-layout-tool/commit/7c1cad990f591d914f24a0d0d43709550671dbba))


### Bug Fixes

* **bin-designer:** limit a ring's radius to what keeps each copy on the floor ([#5549](https://github.com/andymai/gridfinity-layout-tool/issues/5549)) ([80dd768](https://github.com/andymai/gridfinity-layout-tool/commit/80dd768da8379f00b55e4d8bc4beb38ecf1e79d9))
* **deps:** bump minimatch to 11.0.10 for GHSA-3924-r96c-gp9w ([#5616](https://github.com/andymai/gridfinity-layout-tool/issues/5616)) ([c9352e8](https://github.com/andymai/gridfinity-layout-tool/commit/c9352e8f3fe488de62837054e82862cd0a7d7f19))
* **designer:** give a compartment with a null text an empty text, so the design syncs ([#5591](https://github.com/andymai/gridfinity-layout-tool/issues/5591)) ([1671297](https://github.com/andymai/gridfinity-layout-tool/commit/167129752f13beef89f30f17633b99f79f594a6b))
* **mcp:** give each tool a title annotation and keep directions out of descriptions ([#5538](https://github.com/andymai/gridfinity-layout-tool/issues/5538)) ([e453ed6](https://github.com/andymai/gridfinity-layout-tool/commit/e453ed694323dd017cef3034814f604666bdf757))
* **scan:** make the scan dialog's photo lines true when photos go to the server ([#5584](https://github.com/andymai/gridfinity-layout-tool/issues/5584)) ([12d85f4](https://github.com/andymai/gridfinity-layout-tool/commit/12d85f4481ed31849f0a28afe1531bb0c97552ac))
* **sync:** open another layout when a second device deletes the open one ([#5592](https://github.com/andymai/gridfinity-layout-tool/issues/5592)) ([d0ddc79](https://github.com/andymai/gridfinity-layout-tool/commit/d0ddc7962521824383eda0a4b5e993399609d1a8))
* **trace:** keep the GPU container for one scan session ([#5604](https://github.com/andymai/gridfinity-layout-tool/issues/5604)) ([1826f72](https://github.com/andymai/gridfinity-layout-tool/commit/1826f72cef019e18e92997699933c06ab8d39067))


### Performance

* **ask-ai:** list each section in the page map as its anchor alone ([#5541](https://github.com/andymai/gridfinity-layout-tool/issues/5541)) ([e994efa](https://github.com/andymai/gridfinity-layout-tool/commit/e994efafeea1617242f68b0159a44bbcc41e7024))

## [4.564.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.563.0...gridfinity-layout-tool-v4.564.0) (2026-12-05)


### Features

* **baseplate:** hold a print bed and baseplate settings in a drawer link ([#5520](https://github.com/andymai/gridfinity-layout-tool/issues/5520)) ([f1ffaeb](https://github.com/andymai/gridfinity-layout-tool/commit/f1ffaeb0a1eb3ec6dff2d0d777ded50c4ad7a25e))
* **designer:** hold a tool set in a design link as its recipe ([#5518](https://github.com/andymai/gridfinity-layout-tool/issues/5518)) ([f45e2b3](https://github.com/andymai/gridfinity-layout-tool/commit/f45e2b346701e72dc4880d034eab5f6b180a7b05))
* **designer:** open a design from a #design= link ([#5514](https://github.com/andymai/gridfinity-layout-tool/issues/5514)) ([03710d8](https://github.com/andymai/gridfinity-layout-tool/commit/03710d8b2849547f53b695ff2cdb80d998608816))
* **mcp:** add docs tools, resources and prompts ([#5512](https://github.com/andymai/gridfinity-layout-tool/issues/5512)) ([fd25e4b](https://github.com/andymai/gridfinity-layout-tool/commit/fd25e4bddec2ef035609114736e59cf98afb38d4))
* **mcp:** add the baseplate_setup tool ([#5521](https://github.com/andymai/gridfinity-layout-tool/issues/5521)) ([69f2be8](https://github.com/andymai/gridfinity-layout-tool/commit/69f2be8c6a69060779b8ff10c6810dbc0a5c095e))
* **mcp:** add the design_bin tool ([#5516](https://github.com/andymai/gridfinity-layout-tool/issues/5516)) ([147880d](https://github.com/andymai/gridfinity-layout-tool/commit/147880d428c1fe08529aa8b54ec28c65509922db))
* **mcp:** cut a wrench or hex key set into a design_bin design ([#5519](https://github.com/andymai/gridfinity-layout-tool/issues/5519)) ([dae65d8](https://github.com/andymai/gridfinity-layout-tool/commit/dae65d86c66ecbab99caef1ecd8e01db76fd6ac4))
* **mcp:** return a drawing of the bin from design_bin ([#5525](https://github.com/andymai/gridfinity-layout-tool/issues/5525)) ([0edb62e](https://github.com/andymai/gridfinity-layout-tool/commit/0edb62ea59b845b41b6f6310e4083996a3c4317b))
* **mcp:** return a picture of the plan from plan_layout ([#5524](https://github.com/andymai/gridfinity-layout-tool/issues/5524)) ([687509b](https://github.com/andymai/gridfinity-layout-tool/commit/687509bd0ec9dc251391daaebc5d19ef4d341ae6))
* **mcp:** return each tool result as structured content ([#5511](https://github.com/andymai/gridfinity-layout-tool/issues/5511)) ([f3a3288](https://github.com/andymai/gridfinity-layout-tool/commit/f3a328845fe1271774093e6ab5baa17c8f99f1cb))
* **mcp:** return the bin designer's checks from design_bin ([#5523](https://github.com/andymai/gridfinity-layout-tool/issues/5523)) ([885e73f](https://github.com/andymai/gridfinity-layout-tool/commit/885e73f2b847232d90a3baba303fd7c791b9e6b5))
* **mcp:** serve protocol 2026-07-28 on the v2 SDK ([#5510](https://github.com/andymai/gridfinity-layout-tool/issues/5510)) ([e998b99](https://github.com/andymai/gridfinity-layout-tool/commit/e998b99917144254f4e9ae1d8f9e7985c75f3d81))
* **mcp:** serve the Agent Skill as skill resources ([#5513](https://github.com/andymai/gridfinity-layout-tool/issues/5513)) ([1d37a0f](https://github.com/andymai/gridfinity-layout-tool/commit/1d37a0f6f69ef94a5340253a7a816a9ebb7c99f9))
* **mcp:** show the bin drawing as an MCP App for design_bin ([#5527](https://github.com/andymai/gridfinity-layout-tool/issues/5527)) ([944ddbd](https://github.com/andymai/gridfinity-layout-tool/commit/944ddbd4be01de1a144b6e74dc41f762a95399d2))
* **mcp:** show the drawer map as an MCP App for plan_layout ([#5526](https://github.com/andymai/gridfinity-layout-tool/issues/5526)) ([db99085](https://github.com/andymai/gridfinity-layout-tool/commit/db990858495ef1053429029455c4eac248e64876))
* **mcp:** take a print bed in plan_layout and name the bins that print in pieces ([#5522](https://github.com/andymai/gridfinity-layout-tool/issues/5522)) ([121f65f](https://github.com/andymai/gridfinity-layout-tool/commit/121f65f2cde38061557c9069273c38ad2453f970))
* **oauth:** add the authorize and consent endpoints, behind the switch ([#5531](https://github.com/andymai/gridfinity-layout-tool/issues/5531)) ([8e0ca2a](https://github.com/andymai/gridfinity-layout-tool/commit/8e0ca2a16c15e97fe8ff92a94756ba88dbce152a))
* **oauth:** add the consent page for an assistant that asks for account access ([#5532](https://github.com/andymai/gridfinity-layout-tool/issues/5532)) ([a09d4a5](https://github.com/andymai/gridfinity-layout-tool/commit/a09d4a53d1b67de8f0bff191d3cf7f0ae99dab0d))
* **oauth:** add the discovery documents and the token endpoint, behind a switch ([#5529](https://github.com/andymai/gridfinity-layout-tool/issues/5529)) ([31b07c6](https://github.com/andymai/gridfinity-layout-tool/commit/31b07c612d61519bcb92787aeb694996c101ce6c))
* **oauth:** add the token store for connected assistants ([#5528](https://github.com/andymai/gridfinity-layout-tool/issues/5528)) ([98ce14e](https://github.com/andymai/gridfinity-layout-tool/commit/98ce14eefa0e5e985127348055c852e9c2646ed0))
* **oauth:** read a client's metadata document with SSRF guards ([#5530](https://github.com/andymai/gridfinity-layout-tool/issues/5530)) ([d4139ea](https://github.com/andymai/gridfinity-layout-tool/commit/d4139ea314b8f1551c450ff73eb47ef32fb3c6d6))


### Bug Fixes

* **ci:** cap opentelemetry-api below 1.46 for the trace service ([#5508](https://github.com/andymai/gridfinity-layout-tool/issues/5508)) ([de01be5](https://github.com/andymai/gridfinity-layout-tool/commit/de01be5962bc99d97d52a7fad0b9de32eaf018a8))
* **deps:** move dompurify to 3.5.0 for two template bypass advisories ([#5507](https://github.com/andymai/gridfinity-layout-tool/issues/5507)) ([5fc8cfa](https://github.com/andymai/gridfinity-layout-tool/commit/5fc8cfa4fc4f1928fe84f4ad2bb9d4a5d0f4c65b))
* **labels:** keep the stacking lip above a row-wide label tab ([#5534](https://github.com/andymai/gridfinity-layout-tool/issues/5534)) ([7fdabc6](https://github.com/andymai/gridfinity-layout-tool/commit/7fdabc647f84a6cc350f21d55222d1114cef97e4))

## [4.563.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.562.0...gridfinity-layout-tool-v4.563.0) (2026-12-04)


### Features

* **baseplate:** put one connector at the middle of a one-cell seam ([#5480](https://github.com/andymai/gridfinity-layout-tool/issues/5480)) ([f60881d](https://github.com/andymai/gridfinity-layout-tool/commit/f60881d3aff7ef860764f81d52f026b4d02f9097))
* **cutouts:** keep cutouts apart by a gap that the print checks flag ([#5497](https://github.com/andymai/gridfinity-layout-tool/issues/5497)) ([8c11a62](https://github.com/andymai/gridfinity-layout-tool/commit/8c11a627f5ae99757f7948393517e1058e242dff))
* **cutouts:** outline the top of every pocket with an entry edge ([#5481](https://github.com/andymai/gridfinity-layout-tool/issues/5481)) ([fbd13ef](https://github.com/andymai/gridfinity-layout-tool/commit/fbd13ef90514cf30eae77427f406ef675a491efb))
* **cutouts:** snap a dragged cutout onto other shapes and the bin ([#5483](https://github.com/andymai/gridfinity-layout-tool/issues/5483)) ([1166392](https://github.com/andymai/gridfinity-layout-tool/commit/1166392dd0ab4116efd692d46aed34ea03975e13))
* **cutouts:** snap a dragged cutout to even spacing in its row ([#5489](https://github.com/andymai/gridfinity-layout-tool/issues/5489)) ([c46708a](https://github.com/andymai/gridfinity-layout-tool/commit/c46708a5795a8c73ae32b9e8036d7ddd9a3395af))
* **cutouts:** snap a resized edge onto other shapes and the bin ([#5485](https://github.com/andymai/gridfinity-layout-tool/issues/5485)) ([99cdd56](https://github.com/andymai/gridfinity-layout-tool/commit/99cdd5615125dc317992a6c16baa2a006f04d6f1))
* **cutouts:** stop a drag or a nudge at the keep-apart gap ([#5498](https://github.com/andymai/gridfinity-layout-tool/issues/5498)) ([4a81d18](https://github.com/andymai/gridfinity-layout-tool/commit/4a81d181b70c080dd9a129d6d608d4bb21d1f399))
* **cutouts:** stop a resize at the keep-apart gap ([#5500](https://github.com/andymai/gridfinity-layout-tool/issues/5500)) ([10e7724](https://github.com/andymai/gridfinity-layout-tool/commit/10e77245db49f50ff530788fe3b500c3d518b820))


### Bug Fixes

* **baseplate:** say when no seam is long enough for a connector ([#5477](https://github.com/andymai/gridfinity-layout-tool/issues/5477)) ([2744d89](https://github.com/andymai/gridfinity-layout-tool/commit/2744d894544417abfb2faaccb871ac73eaa527be))
* **bin-designer:** keep the compartment height label off the width label ([#5493](https://github.com/andymai/gridfinity-layout-tool/issues/5493)) ([b13df8c](https://github.com/andymai/gridfinity-layout-tool/commit/b13df8c09665e62d1a3341da7194dd0ea65c24e9))
* **cutouts:** check the walls of a full mask, and see a nested piece of an imprint ([#5502](https://github.com/andymai/gridfinity-layout-tool/issues/5502)) ([cebf4a1](https://github.com/andymai/gridfinity-layout-tool/commit/cebf4a17e50ff5a84fd87c061ec93d2381eb5ecb))
* **cutouts:** draw and check a shallow mesh imprint where its tool opens ([#5492](https://github.com/andymai/gridfinity-layout-tool/issues/5492)) ([0ffbcf8](https://github.com/andymai/gridfinity-layout-tool/commit/0ffbcf825c1dca58fff5d4aff1814105151ba9d0))
* **cutouts:** resize a turned cutout from the handle you drag ([#5491](https://github.com/andymai/gridfinity-layout-tool/issues/5491)) ([525f2dc](https://github.com/andymai/gridfinity-layout-tool/commit/525f2dc435ae35fa3025c9d25861e44cb140c6ca))
* **cutouts:** run a leaning cutout's full depth on to the floor ([#5495](https://github.com/andymai/gridfinity-layout-tool/issues/5495)) ([8400640](https://github.com/andymai/gridfinity-layout-tool/commit/8400640a159282f77664fd8908a484efb9051d19))
* **cutouts:** stop a dotted line from drawing inside a rectangle cutout ([#5490](https://github.com/andymai/gridfinity-layout-tool/issues/5490)) ([2f2f302](https://github.com/andymai/gridfinity-layout-tool/commit/2f2f302d677bb0928a5d0b15438ba1e2422bc3fc))
* **cutouts:** test a path's scaled outline against the board shape ([#5496](https://github.com/andymai/gridfinity-layout-tool/issues/5496)) ([d7e0fd7](https://github.com/andymai/gridfinity-layout-tool/commit/d7e0fd754899858b2f58a8e5d1bbcd6ecea3485b))
* **generation:** stand a leaned pocket's wall upright under its entry edge ([#5504](https://github.com/andymai/gridfinity-layout-tool/issues/5504)) ([2ebb85c](https://github.com/andymai/gridfinity-layout-tool/commit/2ebb85c00d20b386714678516ed58d94764529d7))
* **labels:** centre tab captions on the part of the shelf in view ([#5494](https://github.com/andymai/gridfinity-layout-tool/issues/5494)) ([5cd3e62](https://github.com/andymai/gridfinity-layout-tool/commit/5cd3e62ee5418f44debb7fb308244700fc3577ff))
* **labels:** say when the tab height is above the top of the bin ([#5505](https://github.com/andymai/gridfinity-layout-tool/issues/5505)) ([9a695d8](https://github.com/andymai/gridfinity-layout-tool/commit/9a695d88862a6d89072c255b4b47ade7aab2b0fe))
* **labels:** shrink only the caption that cannot hold a fixed size ([#5503](https://github.com/andymai/gridfinity-layout-tool/issues/5503)) ([b9c648e](https://github.com/andymai/gridfinity-layout-tool/commit/b9c648e2f16a0b881f907feb6809479171212850))

## [4.562.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.561.0...gridfinity-layout-tool-v4.562.0) (2026-12-03)


### Features

* **ask-ai:** send each server tool's result in Ask AI traces ([#5462](https://github.com/andymai/gridfinity-layout-tool/issues/5462)) ([b16effd](https://github.com/andymai/gridfinity-layout-tool/commit/b16effdcc975505a986aba4eea8e4fdf73687fd6))
* **export:** split a slide tray and a knife rest that are too large for the print bed ([#5466](https://github.com/andymai/gridfinity-layout-tool/issues/5466)) ([ec420fa](https://github.com/andymai/gridfinity-layout-tool/commit/ec420fa8d75b8465346c720cc8dff2f6259cfc03))
* **lids:** split a lid that is too large for the print bed ([#5464](https://github.com/andymai/gridfinity-layout-tool/issues/5464)) ([bc4c8f9](https://github.com/andymai/gridfinity-layout-tool/commit/bc4c8f9698ca1528816d7a69a8a1467345dbc744))


### Bug Fixes

* **ask-ai:** give the margin on each side, and name the grid of a typed plate size ([#5461](https://github.com/andymai/gridfinity-layout-tool/issues/5461)) ([fd7b717](https://github.com/andymai/gridfinity-layout-tool/commit/fd7b717a1e89865f5c0f4d41c4842b9519a732da))
* **bin-designer:** select a moved divider where it shows ([#5467](https://github.com/andymai/gridfinity-layout-tool/issues/5467)) ([aa05e58](https://github.com/andymai/gridfinity-layout-tool/commit/aa05e5808b07685b5a5e78762006d82d54a72273))
* **bin-designer:** size an auto scoop from its depth, not the compartment width ([#5470](https://github.com/andymai/gridfinity-layout-tool/issues/5470)) ([167b20c](https://github.com/andymai/gridfinity-layout-tool/commit/167b20cc6a27f8cb6cf1541bf5e7eacee169a241))
* **generation:** cut a leaned pocket's entry edge along its whole opening ([#5472](https://github.com/andymai/gridfinity-layout-tool/issues/5472)) ([80068f7](https://github.com/andymai/gridfinity-layout-tool/commit/80068f75ef7bd4cf09cf821f923dc550e7686798))
* **seo-images:** size the example drawers' bins to the items they hold ([#5457](https://github.com/andymai/gridfinity-layout-tool/issues/5457)) ([b63877b](https://github.com/andymai/gridfinity-layout-tool/commit/b63877b0fe8c67fbd82cc810a6430e2f8ac555a8))

## [4.561.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.560.0...gridfinity-layout-tool-v4.561.0) (2026-12-02)


### Features

* **bin-designer:** point at a compartment in 3D to see its size, pin it, or show every size ([#5451](https://github.com/andymai/gridfinity-layout-tool/issues/5451)) ([55440bd](https://github.com/andymai/gridfinity-layout-tool/commit/55440bd4cf224dce02de675f8ce8be449e0654f3))
* **bin-designer:** show sizes in the unit the reader measures in, with millimeters on hover ([#5454](https://github.com/andymai/gridfinity-layout-tool/issues/5454)) ([edb8046](https://github.com/andymai/gridfinity-layout-tool/commit/edb80462706dcd036d94ca9f79b4ed316541060d))
* **bin-designer:** show the server's live trace in the trace view, with Compare ([#5427](https://github.com/andymai/gridfinity-layout-tool/issues/5427)) ([0961595](https://github.com/andymai/gridfinity-layout-tool/commit/0961595eb454c99c456c90e7e79a5878c0af5540))
* **scan:** graduate sharper tool outlines out of Labs ([#5444](https://github.com/andymai/gridfinity-layout-tool/issues/5444)) ([f128285](https://github.com/andymai/gridfinity-layout-tool/commit/f128285ae3f933378899bb4bbf95b73354e25d19))
* **scan:** name the card or sheet on the photo, and let the reader rule out a card that is something else ([#5455](https://github.com/andymai/gridfinity-layout-tool/issues/5455)) ([6501884](https://github.com/andymai/gridfinity-layout-tool/commit/650188493beed2459c757e430c00524e3ebc9663))
* **scan:** offer the GPU server after this device's trace shows ([#5446](https://github.com/andymai/gridfinity-layout-tool/issues/5446)) ([3896f88](https://github.com/andymai/gridfinity-layout-tool/commit/3896f889ab326676e12a8ab3e2cabc7fc58a593f))
* **scan:** open iPhone HEIC photos in Chrome and Firefox ([#5432](https://github.com/andymai/gridfinity-layout-tool/issues/5432)) ([9dda72a](https://github.com/andymai/gridfinity-layout-tool/commit/9dda72abb8a0a77e820a828fbc1d826e2526e348))
* **scan:** show the device's trace at once in the scan dialog, and sharpen it live ([#5426](https://github.com/andymai/gridfinity-layout-tool/issues/5426)) ([630a863](https://github.com/andymai/gridfinity-layout-tool/commit/630a8638882b75f728c4e99390d70ae6e9d2607f))
* **scan:** size a scan from a tool's known length, and point at a listed tool to see its size on the photo ([#5456](https://github.com/andymai/gridfinity-layout-tool/issues/5456)) ([80cf240](https://github.com/andymai/gridfinity-layout-tool/commit/80cf2401964ea000ed84e8bc2a2d46e28521efb7))
* **scan:** stream the trace server's steps, and wake it when a scan opens ([#5425](https://github.com/andymai/gridfinity-layout-tool/issues/5425)) ([cd96ef9](https://github.com/andymai/gridfinity-layout-tool/commit/cd96ef925a8740d76dd3c91b7afc0c710d912253))
* **scan:** switch between this device's trace and the GPU server's, each with its own edits ([#5447](https://github.com/andymai/gridfinity-layout-tool/issues/5447)) ([f64d0a8](https://github.com/andymai/gridfinity-layout-tool/commit/f64d0a8938d311bfaf58a60bd228397a96ddc85c))


### Bug Fixes

* **bin-designer:** join a moved divider to the walls at its ends, and keep scoops beside a straight move ([#5448](https://github.com/andymai/gridfinity-layout-tool/issues/5448)) ([eb3ccdb](https://github.com/andymai/gridfinity-layout-tool/commit/eb3ccdb255a6ca6aba814470b1999e806435a462))
* **bin-designer:** lay the 3D compartment sizes and picker over the interior as built ([#5452](https://github.com/andymai/gridfinity-layout-tool/issues/5452)) ([6aa517e](https://github.com/andymai/gridfinity-layout-tool/commit/6aa517e97467404c16b2995a9f6403f34235e67c))
* **bin-designer:** make the 3D compartment size follow Shift, and keep its labels apart ([#5445](https://github.com/andymai/gridfinity-layout-tool/issues/5445)) ([39720be](https://github.com/andymai/gridfinity-layout-tool/commit/39720be07a8fedf6f7506094c5b88421acb9dceb))
* **bin-designer:** name removable dividers when a sliding lid cannot fit ([#5411](https://github.com/andymai/gridfinity-layout-tool/issues/5411)) ([ffcdfac](https://github.com/andymai/gridfinity-layout-tool/commit/ffcdface5ad5648c9731a40936d999e490df1eee))
* **deps:** move cross-spawn, glob, minimatch and terser past today's advisories ([#5418](https://github.com/andymai/gridfinity-layout-tool/issues/5418)) ([9048201](https://github.com/andymai/gridfinity-layout-tool/commit/90482019bc61bfb74cc6743a0588afb665024643))
* **deps:** move tar to 8.x for the December 2026 advisories ([#5441](https://github.com/andymai/gridfinity-layout-tool/issues/5441)) ([5975781](https://github.com/andymai/gridfinity-layout-tool/commit/5975781c7795b34e9da9b1a4e1ae628ed73577ad))
* **scan:** keep a tool's thin part when the model redraws only its bulk ([#5412](https://github.com/andymai/gridfinity-layout-tool/issues/5412)) ([ca436a8](https://github.com/andymai/gridfinity-layout-tool/commit/ca436a8e41c56a08823eec419dca4f77792b3f30))
* **scan:** let a tap switch Compare on a phone, and keep iOS from ending a hold ([#5429](https://github.com/andymai/gridfinity-layout-tool/issues/5429)) ([f90818e](https://github.com/andymai/gridfinity-layout-tool/commit/f90818eeb11ff73e229896872fa3d2a5fbaca4dd))
* **trace:** run the trace service as a Modal Server, so Modal keeps no photo ([#5442](https://github.com/andymai/gridfinity-layout-tool/issues/5442)) ([bc40d4d](https://github.com/andymai/gridfinity-layout-tool/commit/bc40d4de556269b56ec454a09b0204a5a6a0df2c))
* **trace:** say in the app where a tool photo goes, and that the server didn't answer ([#5440](https://github.com/andymai/gridfinity-layout-tool/issues/5440)) ([45d5fc7](https://github.com/andymai/gridfinity-layout-tool/commit/45d5fc79fd67274c8808329ca3da2ae9fefd5354))
* **trace:** serve a scan's wake-up and its photo from one GPU container ([#5424](https://github.com/andymai/gridfinity-layout-tool/issues/5424)) ([77e3f78](https://github.com/andymai/gridfinity-layout-tool/commit/77e3f782289f80bc612229f99fd5560b941431e2))
* **trace:** wake a GPU once per token, read only browser photo formats, and keep tokens to this site ([#5428](https://github.com/andymai/gridfinity-layout-tool/issues/5428)) ([1cd9a3e](https://github.com/andymai/gridfinity-layout-tool/commit/1cd9a3e37094c06df924e163c471e9cbc67adf62))

## [4.560.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.559.0...gridfinity-layout-tool-v4.560.0) (2026-12-01)


### Features

* **ask-ai:** ask what a drawer holds, and plan the bins that the chat designed ([#5408](https://github.com/andymai/gridfinity-layout-tool/issues/5408)) ([a48dd18](https://github.com/andymai/gridfinity-layout-tool/commit/a48dd18fccc3ebe6deb5334e98fcaf6723e2ce2a))
* **ask-ai:** clean up a traced outline with /smooth, within a bound on main-thread time ([#5392](https://github.com/andymai/gridfinity-layout-tool/issues/5392)) ([4e6456d](https://github.com/andymai/gridfinity-layout-tool/commit/4e6456da30163c5379fb5aa15fca8b0498740c33))
* **ask-ai:** clean up a traced outline with the editor's Outline tool, and add /smooth ([#5371](https://github.com/andymai/gridfinity-layout-tool/issues/5371)) ([4c6a136](https://github.com/andymai/gridfinity-layout-tool/commit/4c6a13648e1199a822fe058eeb7285a8da3b0d87))
* **ask-ai:** gather a plan's free space into one area ([#5402](https://github.com/andymai/gridfinity-layout-tool/issues/5402)) ([8448048](https://github.com/andymai/gridfinity-layout-tool/commit/84480484956d36268bf9fdae349827be280dbe83))
* **ask-ai:** offer tap answers when Ask AI in the app needs a choice ([#5406](https://github.com/andymai/gridfinity-layout-tool/issues/5406)) ([280dc13](https://github.com/andymai/gridfinity-layout-tool/commit/280dc13b529e166b79d6bf17581af444f9d2aa46))
* **ask-ai:** place planned bins in category zones of straight rows ([#5395](https://github.com/andymai/gridfinity-layout-tool/issues/5395)) ([1da284f](https://github.com/andymai/gridfinity-layout-tool/commit/1da284fd35560ef6e755edb1bee11602a97f42a8))
* **ask-ai:** put a design change and its pockets on one card ([#5407](https://github.com/andymai/gridfinity-layout-tool/issues/5407)) ([dc8df50](https://github.com/andymai/gridfinity-layout-tool/commit/dc8df5061854a8315681f43306feb708b5d3b80b))
* **ask-ai:** send each tool call's input in Ask AI traces ([#5403](https://github.com/andymai/gridfinity-layout-tool/issues/5403)) ([61048e0](https://github.com/andymai/gridfinity-layout-tool/commit/61048e0046bdd3947f16c8c10b98f75f9d6a07db))
* **bin-designer:** add a trapezoid cutout shape to the model and generator ([#5397](https://github.com/andymai/gridfinity-layout-tool/issues/5397)) ([7c8c222](https://github.com/andymai/gridfinity-layout-tool/commit/7c8c2220edd4cbcda71f00fb15b650ba2aab6824))
* **bin-designer:** add hex key sets to Add a tool set ([#5388](https://github.com/andymai/gridfinity-layout-tool/issues/5388)) ([c819800](https://github.com/andymai/gridfinity-layout-tool/commit/c81980092910a25ddc6f1dfe18b4b03eafa3e11a))
* **bin-designer:** draw and edit trapezoid cutouts, and let Ask AI propose them ([#5399](https://github.com/andymai/gridfinity-layout-tool/issues/5399)) ([5ff4172](https://github.com/andymai/gridfinity-layout-tool/commit/5ff417263272ab3e13142cb14c35c3241216dd1f))
* **docs-ask-ai:** let a docs chat allow reads once, as the app does ([#5409](https://github.com/andymai/gridfinity-layout-tool/issues/5409)) ([84b4150](https://github.com/andymai/gridfinity-layout-tool/commit/84b4150ee2d6449bc1ff1e7168024199bdf5b581))


### Bug Fixes

* **ask-ai:** hide narration before a tool call, think harder on change turns, and answer short in the app ([#5400](https://github.com/andymai/gridfinity-layout-tool/issues/5400)) ([de6e1bc](https://github.com/andymai/gridfinity-layout-tool/commit/de6e1bc1242f4b8dec899931403db78a935e2e27))
* **bin-designer:** fit the custom shape grid to the panel on large bins ([#5396](https://github.com/andymai/gridfinity-layout-tool/issues/5396)) ([007ff3c](https://github.com/andymai/gridfinity-layout-tool/commit/007ff3c0775b5eb5385ce712f21c5b0e7f288089))
* **bin-designer:** keep the last design when storage fails at startup ([#5376](https://github.com/andymai/gridfinity-layout-tool/issues/5376)) ([21f5cc4](https://github.com/andymai/gridfinity-layout-tool/commit/21f5cc40a406594f075c48dedde86676b60cefd9))
* **bin-designer:** make the custom shape editor work on bins over 10 units ([#5394](https://github.com/andymai/gridfinity-layout-tool/issues/5394)) ([3896d9b](https://github.com/andymai/gridfinity-layout-tool/commit/3896d9b00221358a04a6c18e794694bedab7fcb7))
* **bin-designer:** paint every cell that a drag crosses in the custom shape grid ([#5401](https://github.com/andymai/gridfinity-layout-tool/issues/5401)) ([18089b2](https://github.com/andymai/gridfinity-layout-tool/commit/18089b263d0caa44c9dd0d59ee1f5e143a50ef7f))
* **generation:** treat a WebAssembly feature that V8 does not enable as an unsupported browser ([#5372](https://github.com/andymai/gridfinity-layout-tool/issues/5372)) ([d05eaec](https://github.com/andymai/gridfinity-layout-tool/commit/d05eaec6993d1f95f07849c85616045b3cb39463))
* **settings:** say that the analytics switch also sends Ask AI chats ([#5404](https://github.com/andymai/gridfinity-layout-tool/issues/5404)) ([2c235b9](https://github.com/andymai/gridfinity-layout-tool/commit/2c235b9e10a4ee219d26686f331f54379d416748))
* **storage:** skip the upgrade when WebKit fires upgradeneeded after the version change aborts ([#5373](https://github.com/andymai/gridfinity-layout-tool/issues/5373)) ([e646332](https://github.com/andymai/gridfinity-layout-tool/commit/e64633264567b04bff2e0f57906b58c1a9ea2676))

## [4.559.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.558.0...gridfinity-layout-tool-v4.559.0) (2026-11-30)


### Features

* **seo:** retarget the bin and baseplate pages, and retitle docs pages for search ([#5361](https://github.com/andymai/gridfinity-layout-tool/issues/5361)) ([a0fb8ba](https://github.com/andymai/gridfinity-layout-tool/commit/a0fb8badf6ea85e99c3a223eb4a2f6fb4a991228))
* **whats-new:** announce Ask AI in Labs ([#5369](https://github.com/andymai/gridfinity-layout-tool/issues/5369)) ([4f4483b](https://github.com/andymai/gridfinity-layout-tool/commit/4f4483bf877cf796c21b3c02817be0d88e937f54))

## [4.558.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.557.0...gridfinity-layout-tool-v4.558.0) (2026-11-30)


### Features

* **ask-ai:** add a tool set of wrench pockets through the pocket tool ([#5357](https://github.com/andymai/gridfinity-layout-tool/issues/5357)) ([e6b6d59](https://github.com/andymai/gridfinity-layout-tool/commit/e6b6d5922fbc83ba4dd9bbb25ef8c7f378d24ddd))
* **ask-ai:** add the pocket checks to /check, and the editor's fix as applyFix ([#5363](https://github.com/andymai/gridfinity-layout-tool/issues/5363)) ([702d0b3](https://github.com/andymai/gridfinity-layout-tool/commit/702d0b32aa3c73d16ea9a8e407a1bbf5aa499af6))
* **ask-ai:** arrange, align, distribute and center pockets through the pocket tool ([#5359](https://github.com/andymai/gridfinity-layout-tool/issues/5359)) ([e88781d](https://github.com/andymai/gridfinity-layout-tool/commit/e88781df7917999c76f2400a5eb838f14fc3d53f))
* **ask-ai:** change a bin design from the chat ([#5336](https://github.com/andymai/gridfinity-layout-tool/issues/5336)) ([50091ba](https://github.com/andymai/gridfinity-layout-tool/commit/50091ba6b646123f52f68131366a3a1f4449180a))
* **ask-ai:** limit chats by size, condense long chats in place, and raise the app cap to $5 ([#5320](https://github.com/andymai/gridfinity-layout-tool/issues/5320)) ([376918d](https://github.com/andymai/gridfinity-layout-tool/commit/376918d09c5191019b9677c228b9b0735f170ea4))
* **ask-ai:** list pocket changes on the app door, with their card ([#5352](https://github.com/andymai/gridfinity-layout-tool/issues/5352)) ([a1f5500](https://github.com/andymai/gridfinity-layout-tool/commit/a1f5500a87e5d70eecc5372001cf51fb4d87289a))
* **ask-ai:** name the fill top as room for a tool set under a floor-held fill ([#5360](https://github.com/andymai/gridfinity-layout-tool/issues/5360)) ([b2c55d0](https://github.com/andymai/gridfinity-layout-tool/commit/b2c55d0b4d87566e00b76d748d1cf897861377e2))
* **ask-ai:** open the app door to staff accounts only ([#5350](https://github.com/andymai/gridfinity-layout-tool/issues/5350)) ([5487d0d](https://github.com/andymai/gridfinity-layout-tool/commit/5487d0da40581770fe20f68e0574881861b1f8a0))
* **ask-ai:** pack for the smallest bin with fit.1, and add /arrange ([#5362](https://github.com/andymai/gridfinity-layout-tool/issues/5362)) ([9ed48a6](https://github.com/andymai/gridfinity-layout-tool/commit/9ed48a6cd19c447d4af561e4dcafae999a5e1c89))
* **ask-ai:** propose pocket changes on the open design ([#5349](https://github.com/andymai/gridfinity-layout-tool/issues/5349)) ([3da9e8d](https://github.com/andymai/gridfinity-layout-tool/commit/3da9e8ddfec4f11ebcb8229f5d5e89a3e65db2b9))
* **ask-ai:** put Ask AI in the app behind a Labs flag ([#5358](https://github.com/andymai/gridfinity-layout-tool/issues/5358)) ([a05f0d2](https://github.com/andymai/gridfinity-layout-tool/commit/a05f0d2a195a6d0c44c5b40cb21686c3ae6d7aac))
* **ask-ai:** read the pockets of the open design ([#5340](https://github.com/andymai/gridfinity-layout-tool/issues/5340)) ([3204b80](https://github.com/andymai/gridfinity-layout-tool/commit/3204b80a8a899db4cb70130d17ac85379c6fa831))
* **ask-ai:** send a photo with a question in the app ([#5347](https://github.com/andymai/gridfinity-layout-tool/issues/5347)) ([f15164c](https://github.com/andymai/gridfinity-layout-tool/commit/f15164c60088168e61e8a45d56752c6bc96c52fd))
* **ask-ai:** take a photo with a question on the app door ([#5343](https://github.com/andymai/gridfinity-layout-tool/issues/5343)) ([e8d6098](https://github.com/andymai/gridfinity-layout-tool/commit/e8d60987d2c59ae6fc2cdd9176c242adf6b77192))


### Bug Fixes

* **ask-ai:** keep a named cutout fill on a fill held from the floor ([#5356](https://github.com/andymai/gridfinity-layout-tool/issues/5356)) ([ff32794](https://github.com/andymai/gridfinity-layout-tool/commit/ff32794184cfb6e54ff67f678f1fddbdcb6041f0))
* **ask-ai:** refuse a design change to a key that its setting does not have ([#5344](https://github.com/andymai/gridfinity-layout-tool/issues/5344)) ([e63d2cb](https://github.com/andymai/gridfinity-layout-tool/commit/e63d2cb6c768589ca1b3511de61d980828e4ece4))
* **ask-ai:** refuse null on a required design setting ([#5348](https://github.com/andymai/gridfinity-layout-tool/issues/5348)) ([9057128](https://github.com/andymai/gridfinity-layout-tool/commit/905712899a84ec8a2f52d09bf9cf627c658472a8))
* **bin-designer:** refit a cleaned outline that crosses itself ([#5334](https://github.com/andymai/gridfinity-layout-tool/issues/5334)) ([cea7e70](https://github.com/andymai/gridfinity-layout-tool/commit/cea7e70912c2413f0da46f7c808fc21347db2462))


### Performance

* **shell:** move five on-demand surfaces out of the startup chunk ([#5351](https://github.com/andymai/gridfinity-layout-tool/issues/5351)) ([87022e7](https://github.com/andymai/gridfinity-layout-tool/commit/87022e7f7a95b923c1c9c4e1441cdf281d5a2931))

## [4.557.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.556.0...gridfinity-layout-tool-v4.557.0) (2026-11-29)


### Features

* **account:** add opt-in product emails ([#5330](https://github.com/andymai/gridfinity-layout-tool/issues/5330)) ([45b3f35](https://github.com/andymai/gridfinity-layout-tool/commit/45b3f35d4aea1efb8c8c0efcc14697e97b037505))
* **analytics:** send PostHog traffic through the managed proxy ([#5329](https://github.com/andymai/gridfinity-layout-tool/issues/5329)) ([a5357fb](https://github.com/andymai/gridfinity-layout-tool/commit/a5357fbd28969fbc75e898d4f8d11cbb9a845dcc))
* **api:** record request and sync metrics in PostHog ([#5328](https://github.com/andymai/gridfinity-layout-tool/issues/5328)) ([fb6cffa](https://github.com/andymai/gridfinity-layout-tool/commit/fb6cffa0ec14127bae5da9d44e48faa10eab8fd5))
* **ask-ai:** change the baseplate from the chat, and add /check ([#5331](https://github.com/andymai/gridfinity-layout-tool/issues/5331)) ([8576632](https://github.com/andymai/gridfinity-layout-tool/commit/8576632abb3f0272d7b330d210f00d91dfbe7eb9))
* **ask-ai:** dock Ask AI in every tool and polish the panel ([#5318](https://github.com/andymai/gridfinity-layout-tool/issues/5318)) ([18a661d](https://github.com/andymai/gridfinity-layout-tool/commit/18a661d716a0f18868b11ba179d9514af060d0d9))
* **ask-ai:** read designs and baseplates in the app, and add /plan ([#5321](https://github.com/andymai/gridfinity-layout-tool/issues/5321)) ([edad247](https://github.com/andymai/gridfinity-layout-tool/commit/edad247cdeea8d88e5d378d567141d32e3b3d230))
* **bin-designer:** ghost pockets, a never-inward cleanup and a photo downscale ([#5325](https://github.com/andymai/gridfinity-layout-tool/issues/5325)) ([29bc363](https://github.com/andymai/gridfinity-layout-tool/commit/29bc363eccce6188eaf42411801e84abc1b0eb96))
* **bin-designer:** show a proposed design in a preview canvas ([#5324](https://github.com/andymai/gridfinity-layout-tool/issues/5324)) ([7f62f36](https://github.com/andymai/gridfinity-layout-tool/commit/7f62f3661b2a68fe6241390f8329063a4fe84fb6))
* **generation:** record generation metrics in PostHog ([#5332](https://github.com/andymai/gridfinity-layout-tool/issues/5332)) ([35c01f6](https://github.com/andymai/gridfinity-layout-tool/commit/35c01f6fe471e637b23a50c38e054ff7ae0c6f24))


### Bug Fixes

* **baseplate:** put drill holes where the padding and edge inset say ([#5323](https://github.com/andymai/gridfinity-layout-tool/issues/5323)) ([56b7ccf](https://github.com/andymai/gridfinity-layout-tool/commit/56b7ccffd6495e30b7c1770adae21c88a24c993e))
* **export:** export a combined design again on a new kernel when memory runs out ([#5327](https://github.com/andymai/gridfinity-layout-tool/issues/5327)) ([79d5c45](https://github.com/andymai/gridfinity-layout-tool/commit/79d5c45989e4a4cc397429f1b1ace9457bddbb42))
* **export:** ship the slide tray when it is a design's only extra part ([#5333](https://github.com/andymai/gridfinity-layout-tool/issues/5333)) ([c3c5b78](https://github.com/andymai/gridfinity-layout-tool/commit/c3c5b78bc4d1cbd8d154cdbba603d001398bb56b))
* **storage:** reopen a lost IndexedDB connection and try the operation again ([#5322](https://github.com/andymai/gridfinity-layout-tool/issues/5322)) ([df928d1](https://github.com/andymai/gridfinity-layout-tool/commit/df928d143f1415843b8c1af786939c0a125852d2))
* **storage:** stop a tab from saving a stale layout over another tab's save ([#5314](https://github.com/andymai/gridfinity-layout-tool/issues/5314)) ([2750bb6](https://github.com/andymai/gridfinity-layout-tool/commit/2750bb6dd1b771c12924d45cd58839a0b83dce4c))

## [4.556.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.555.0...gridfinity-layout-tool-v4.556.0) (2026-11-29)


### Features

* **ask-ai:** add the app door to /api/docs-ask, with propose_changes ([#5301](https://github.com/andymai/gridfinity-layout-tool/issues/5301)) ([4975f44](https://github.com/andymai/gridfinity-layout-tool/commit/4975f442301d7d99494df1e6cf0c0b340a040f3c))
* **ask-ai:** add the Ask AI panel to the layout editor ([#5302](https://github.com/andymai/gridfinity-layout-tool/issues/5302)) ([8869957](https://github.com/andymai/gridfinity-layout-tool/commit/8869957618603f45039128ad04b5dcfcdd6e3235))
* **ask-ai:** end drawer-size answers with the drawer, ready to open ([#5297](https://github.com/andymai/gridfinity-layout-tool/issues/5297)) ([197af9c](https://github.com/andymai/gridfinity-layout-tool/commit/197af9c9c20d9f5ee297021a2bded1a36f4e39c7))
* **ask-ai:** hand changes from the docs panel to the app with a #changes= link ([#5308](https://github.com/andymai/gridfinity-layout-tool/issues/5308)) ([1e1b91f](https://github.com/andymai/gridfinity-layout-tool/commit/1e1b91f1260c0e75155e3995bf210ef7ae0c0173))
* **baseplate:** add an Edit shape button to the baseplate page ([#5295](https://github.com/andymai/gridfinity-layout-tool/issues/5295)) ([0ccf7d8](https://github.com/andymai/gridfinity-layout-tool/commit/0ccf7d8c92e3b2db21b9b5474d516ef1e7098250))
* **landing:** open a tool from a /?tool= link ([#5312](https://github.com/andymai/gridfinity-layout-tool/issues/5312)) ([7853172](https://github.com/andymai/gridfinity-layout-tool/commit/78531729a3a7c659e27ead5480e4dc75bb723ecb))
* **landing:** open the bin designer for new visitors at / ([#5307](https://github.com/andymai/gridfinity-layout-tool/issues/5307)) ([2d1dbce](https://github.com/andymai/gridfinity-layout-tool/commit/2d1dbcef55339ffdaee9b8e6cbdca0ab5a822d87))
* **settings:** open the app where you left off, with a Start in setting ([#5311](https://github.com/andymai/gridfinity-layout-tool/issues/5311)) ([8e07689](https://github.com/andymai/gridfinity-layout-tool/commit/8e0768914c1ac055a096e747982c592916a46568))
* **supporters:** draw the Your 2026 link preview from the new cards ([#5293](https://github.com/andymai/gridfinity-layout-tool/issues/5293)) ([002f790](https://github.com/andymai/gridfinity-layout-tool/commit/002f79078831031e946eabbf102e7c7b678be0a2))
* **supporters:** rebuild Your 2026 as loud toy-bin cards on an 88 BPM clock ([#5292](https://github.com/andymai/gridfinity-layout-tool/issues/5292)) ([54072a2](https://github.com/andymai/gridfinity-layout-tool/commit/54072a287eecff4989f13fa5d2d49004c65d4b04))


### Bug Fixes

* **ask-ai:** drop a plan marker that names no plan ([#5310](https://github.com/andymai/gridfinity-layout-tool/issues/5310)) ([953f5d8](https://github.com/andymai/gridfinity-layout-tool/commit/953f5d83fa91e4434b6a807ad72f9e97512a5e4f))
* **ask-ai:** give drawer_fit the half-unit grid that the Fit grid card offers ([#5304](https://github.com/andymai/gridfinity-layout-tool/issues/5304)) ([972d756](https://github.com/andymai/gridfinity-layout-tool/commit/972d75683fea94652f2588eeff5955ff4f3b3e87))
* **ask-ai:** reply in the language of the question, not of the app ([#5294](https://github.com/andymai/gridfinity-layout-tool/issues/5294)) ([203a7bc](https://github.com/andymai/gridfinity-layout-tool/commit/203a7bc175d5f878e168682b0fbd03909f9fb936))
* **bin-designer:** raise the label tab ceiling with the extra wall height ([#5306](https://github.com/andymai/gridfinity-layout-tool/issues/5306)) ([5f1d449](https://github.com/andymai/gridfinity-layout-tool/commit/5f1d4493ed3be05442f6b3aae6354955f0297eae))
* **content:** open the layout planner from planner links ([#5313](https://github.com/andymai/gridfinity-layout-tool/issues/5313)) ([506ada0](https://github.com/andymai/gridfinity-layout-tool/commit/506ada05e708306beb76ec389a5cafcf6c55d1f1))
* **drawer:** show no Fit grid card for a drawer under 21 mm ([#5305](https://github.com/andymai/gridfinity-layout-tool/issues/5305)) ([92e25c9](https://github.com/andymai/gridfinity-layout-tool/commit/92e25c95cecb57103ba3a314dd897987a36d81d1))
* **generation:** drill detachable feet where the cell drills on small grids ([#5298](https://github.com/andymai/gridfinity-layout-tool/issues/5298)) ([76a3bfa](https://github.com/andymai/gridfinity-layout-tool/commit/76a3bfada75901a35c3673262b827823587916d2))
* **generation:** fill the cup corner that a lightweight magnet pad nearly closes ([#5309](https://github.com/andymai/gridfinity-layout-tool/issues/5309)) ([c82427e](https://github.com/andymai/gridfinity-layout-tool/commit/c82427e213df4fdcc943ddbd0e7edf8904a4b580))
* **generation:** judge a moved corner hole by the mouth it really opens ([#5299](https://github.com/andymai/gridfinity-layout-tool/issues/5299)) ([38156b5](https://github.com/andymai/gridfinity-layout-tool/commit/38156b576b9ecc8adbc18c220219c2c278563b0a))
* **generation:** keep a lightweight magnet pad inside its foot ([#5296](https://github.com/andymai/gridfinity-layout-tool/issues/5296)) ([c2e9a2f](https://github.com/andymai/gridfinity-layout-tool/commit/c2e9a2f9324cffc8e6b6bec65e2f5ab43c5769a4))
* **supporters:** pick the most complicated design by design work, not triangles ([#5291](https://github.com/andymai/gridfinity-layout-tool/issues/5291)) ([1cb19e4](https://github.com/andymai/gridfinity-layout-tool/commit/1cb19e44ac0a6e673bb67a4687a79999861e88ed))

## [4.555.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.554.0...gridfinity-layout-tool-v4.555.0) (2026-11-27)


### Features

* **baseplate:** add a New baseplate button to the baseplate header ([#5278](https://github.com/andymai/gridfinity-layout-tool/issues/5278)) ([dd72363](https://github.com/andymai/gridfinity-layout-tool/commit/dd72363e850ce6a1da893343614e6844a353a01f))
* **supporters:** count a maker's 2026 from their drawers and designs ([#5275](https://github.com/andymai/gridfinity-layout-tool/issues/5275)) ([2368b96](https://github.com/andymai/gridfinity-layout-tool/commit/2368b965e543040e9223c2e4be6591984840a776))
* **supporters:** give Your 2026 its own soft-synth tune ([#5285](https://github.com/andymai/gridfinity-layout-tool/issues/5285)) ([90dc0a3](https://github.com/andymai/gridfinity-layout-tool/commit/90dc0a33145023d9198aa3cac1de20f7ed82cd13))
* **supporters:** play a sample year at /your-2026?demo ([#5289](https://github.com/andymai/gridfinity-layout-tool/issues/5289)) ([6230840](https://github.com/andymai/gridfinity-layout-tool/commit/6230840e8eb9314b3ff75fde97d4f228a5ce9d44))
* **supporters:** play Your 2026 as story cards that end in the credits ([#5277](https://github.com/andymai/gridfinity-layout-tool/issues/5277)) ([06a41a9](https://github.com/andymai/gridfinity-layout-tool/commit/06a41a901018de0ec5f6739d964469c72133669e))
* **supporters:** read the year's drawers and designs for Your 2026 ([#5276](https://github.com/andymai/gridfinity-layout-tool/issues/5276)) ([887d2a3](https://github.com/andymai/gridfinity-layout-tool/commit/887d2a37ef8e2dcf305ba05bb49ba33cf2831612))
* **supporters:** save any Your 2026 card as a 9:16 image ([#5287](https://github.com/andymai/gridfinity-layout-tool/issues/5287)) ([a5ecbfc](https://github.com/andymai/gridfinity-layout-tool/commit/a5ecbfc85bb3e4dcb169d6a1464284174d4e7537))
* **supporters:** show a Your 2026 row above the user dock ([#5283](https://github.com/andymai/gridfinity-layout-tool/issues/5283)) ([a14d439](https://github.com/andymai/gridfinity-layout-tool/commit/a14d43972021ecb352a5016c1cb2e330fff96468))
* **supporters:** turn the real bin on the Your 2026 print cards ([#5282](https://github.com/andymai/gridfinity-layout-tool/issues/5282)) ([bcd4371](https://github.com/andymai/gridfinity-layout-tool/commit/bcd4371e525a31d33cc221fddbd2037856266f98))
* **whats-new:** ship the Your 2026 entry ahead of its day with a start date ([#5286](https://github.com/andymai/gridfinity-layout-tool/issues/5286)) ([3644543](https://github.com/andymai/gridfinity-layout-tool/commit/3644543d3ec74adfbe8cbe52d06c0abf05bdb137))


### Bug Fixes

* **deps:** fail a Draco model load when the decoder cannot be fetched ([#5279](https://github.com/andymai/gridfinity-layout-tool/issues/5279)) ([7ff9388](https://github.com/andymai/gridfinity-layout-tool/commit/7ff9388563b54824dec11009e589b88cf9717fbb))
* **deps:** stop idb's transaction done promise echoing a handled request error ([#5280](https://github.com/andymai/gridfinity-layout-tool/issues/5280)) ([3fac7ba](https://github.com/andymai/gridfinity-layout-tool/commit/3fac7ba1849469eaa2cd30dd715d1f2b946fcfa2))
* **generation:** keep large magnet holes off the side of a bin foot ([#5288](https://github.com/andymai/gridfinity-layout-tool/issues/5288)) ([f989e7a](https://github.com/andymai/gridfinity-layout-tool/commit/f989e7a868da781e5a17aee788506c7460d382a7))
* **generation:** put every corner-only hole of a half-unit bin 8 mm from its edge ([#5281](https://github.com/andymai/gridfinity-layout-tool/issues/5281)) ([ff08a01](https://github.com/andymai/gridfinity-layout-tool/commit/ff08a01e10840f9fc4857439bec51bbdd8a72f62))
* **shell:** keep the sidebar dock on screen in tablet panels ([#5284](https://github.com/andymai/gridfinity-layout-tool/issues/5284)) ([c1ee043](https://github.com/andymai/gridfinity-layout-tool/commit/c1ee043d9baa3c4cb27f7cdc4bd2dc07e6fe7288))

## [4.554.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.553.0...gridfinity-layout-tool-v4.554.0) (2026-11-27)


### Features

* **agent:** add baseplate split, bin size and print estimate tools ([#5262](https://github.com/andymai/gridfinity-layout-tool/issues/5262)) ([fdfc7a1](https://github.com/andymai/gridfinity-layout-tool/commit/fdfc7a176f42a77bcd0f96420239efedd2ca9cfd))
* **analytics:** count a plan link that becomes a saved layout ([#5261](https://github.com/andymai/gridfinity-layout-tool/issues/5261)) ([b351bd3](https://github.com/andymai/gridfinity-layout-tool/commit/b351bd3f5a1686986089cdaf7d380e87def8673d))
* **api:** serve the agent tools to outside agents over MCP ([#5264](https://github.com/andymai/gridfinity-layout-tool/issues/5264)) ([f6adf3e](https://github.com/andymai/gridfinity-layout-tool/commit/f6adf3e6c920870ea0a338d3225ab8adc7b62d4c))
* **ask-ai:** answer baseplate splits, filament and bin sizes with the app's own numbers ([#5263](https://github.com/andymai/gridfinity-layout-tool/issues/5263)) ([ea86847](https://github.com/andymai/gridfinity-layout-tool/commit/ea86847fd681035f2ae221f0f54d8189a5a60075))
* **ask-ai:** answer from the reader's own layouts and printer, once they allow it ([#5259](https://github.com/andymai/gridfinity-layout-tool/issues/5259)) ([161cf67](https://github.com/andymai/gridfinity-layout-tool/commit/161cf671070857f5b643bfe1f2855076ed4b7444))
* **ask-ai:** let a turn wait for the reader's browser and resume ([#5257](https://github.com/andymai/gridfinity-layout-tool/issues/5257)) ([bdd00f9](https://github.com/andymai/gridfinity-layout-tool/commit/bdd00f963bd54bac1c64129d922229a8629b357c))
* **ask-ai:** plan a whole drawer and draw it in the answer ([#5256](https://github.com/andymai/gridfinity-layout-tool/issues/5256)) ([81eab15](https://github.com/andymai/gridfinity-layout-tool/commit/81eab155ef3db5bae954ab9f47befcec16c3045e))
* **ask-ai:** read the reader's layouts and printer settings in their browser ([#5258](https://github.com/andymai/gridfinity-layout-tool/issues/5258)) ([458e554](https://github.com/andymai/gridfinity-layout-tool/commit/458e5540a401845f9d6109c42bd8a0899cfb6641))
* **cqrs:** apply a previewed change set as one all-or-nothing edit ([#5266](https://github.com/andymai/gridfinity-layout-tool/issues/5266)) ([673a4cf](https://github.com/andymai/gridfinity-layout-tool/commit/673a4cfe76961993fa3183cb567211fbc1876291))
* **docs:** give Ask AI starter questions about real drawers, tools and printers ([#5252](https://github.com/andymai/gridfinity-layout-tool/issues/5252)) ([9d30c2a](https://github.com/andymai/gridfinity-layout-tool/commit/9d30c2a8733c86857654b3aa16755c851d8c33fe))
* **layouts:** open a planned drawer from a #plan= link ([#5255](https://github.com/andymai/gridfinity-layout-tool/issues/5255)) ([721b30d](https://github.com/andymai/gridfinity-layout-tool/commit/721b30d582ec16803c80ae006d759aeabc52a9b4))
* **skills:** teach outside agents the Layout Tool workflow, and document how to connect one ([#5265](https://github.com/andymai/gridfinity-layout-tool/issues/5265)) ([cf0b64a](https://github.com/andymai/gridfinity-layout-tool/commit/cf0b64af1df2346a6b0d7f3bcb570ccb039a6553))


### Bug Fixes

* **analytics:** keep share and plan link content out of PostHog ([#5260](https://github.com/andymai/gridfinity-layout-tool/issues/5260)) ([33f86ba](https://github.com/andymai/gridfinity-layout-tool/commit/33f86ba11901baeedecdb19505f8671c5be598cd))

## [4.553.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.552.0...gridfinity-layout-tool-v4.553.0) (2026-11-25)


### Features

* **bin-designer:** curve a rectangle pocket's floor into a cradle for cans and bottles ([#5239](https://github.com/andymai/gridfinity-layout-tool/issues/5239)) ([744d40c](https://github.com/andymai/gridfinity-layout-tool/commit/744d40c58ee03ac79657fe7a935b45ed1d401db1))
* **bin-designer:** generate a combination wrench set from a tool catalog ([#5240](https://github.com/andymai/gridfinity-layout-tool/issues/5240)) ([c05986d](https://github.com/andymai/gridfinity-layout-tool/commit/c05986dd2e926b409ee4cbe7d421bf3944599cd3))
* **bin-designer:** rebuild tool sets by part, and add them from the Interior panel ([#5241](https://github.com/andymai/gridfinity-layout-tool/issues/5241)) ([db4179a](https://github.com/andymai/gridfinity-layout-tool/commit/db4179a223d07aff4472639d793d6b911842ad49))
* **bin-designer:** set an exact Bento compartment width and depth in mm ([#5236](https://github.com/andymai/gridfinity-layout-tool/issues/5236)) ([bf3a60e](https://github.com/andymai/gridfinity-layout-tool/commit/bf3a60ed3be188d9b17c7cfcf00dcac2ab420317))
* **design-linking:** show when a linked bin's size differs from its design ([#5222](https://github.com/andymai/gridfinity-layout-tool/issues/5222)) ([26a2c26](https://github.com/andymai/gridfinity-layout-tool/commit/26a2c26665694e30561f39879baccc58d3e601a1))
* **docs:** date each docs page from git when the build has full history ([#5237](https://github.com/andymai/gridfinity-layout-tool/issues/5237)) ([f610f84](https://github.com/andymai/gridfinity-layout-tool/commit/f610f84b5cb2a2776d9beab25feab34236cc9b42))
* **places:** frame a found bin in the 3D preview ([#5209](https://github.com/andymai/gridfinity-layout-tool/issues/5209)) ([0422315](https://github.com/andymai/gridfinity-layout-tool/commit/042231564ae15d0980690d52e3c2001d13e638ff))
* **seo:** link the drawer sizes hub from every content page footer ([#5235](https://github.com/andymai/gridfinity-layout-tool/issues/5235)) ([6098c23](https://github.com/andymai/gridfinity-layout-tool/commit/6098c2358009cb2594d2a84b02c2ffa950a13199))
* **settings:** type drawer and baseplate sizes in millimeters, centimeters or inches ([#5248](https://github.com/andymai/gridfinity-layout-tool/issues/5248)) ([0799157](https://github.com/andymai/gridfinity-layout-tool/commit/079915757cd348f64add69b91a856d2b5b1bcd77))


### Bug Fixes

* **a11y:** keep the layer row's buttons out of its select control ([#5212](https://github.com/andymai/gridfinity-layout-tool/issues/5212)) ([e98f8eb](https://github.com/andymai/gridfinity-layout-tool/commit/e98f8eb56e35c0ff9ddac75338fe2de92295b0cf))
* **design-linking:** keep a knife block's handle rest out of the design size sync ([#5221](https://github.com/andymai/gridfinity-layout-tool/issues/5221)) ([5e1526d](https://github.com/andymai/gridfinity-layout-tool/commit/5e1526d272b22e8799afca69a54a3ef3d214d981))
* **generation:** move to brepjs 20.28.3 and brepkit-wasm 4.11.19 ([#5245](https://github.com/andymai/gridfinity-layout-tool/issues/5245)) ([2a05c9f](https://github.com/andymai/gridfinity-layout-tool/commit/2a05c9fe86856ebf94067681fa64cf8199a1c1c4))
* **generation:** move to manifold-3d 3.5.5 ([#5244](https://github.com/andymai/gridfinity-layout-tool/issues/5244)) ([e502b20](https://github.com/andymai/gridfinity-layout-tool/commit/e502b20a6ea01ff7aae5dbc3b0674721334aa25b))
* **generation:** move to occt-wasm 5.18.3 ([#5243](https://github.com/andymai/gridfinity-layout-tool/issues/5243)) ([83d25ea](https://github.com/andymai/gridfinity-layout-tool/commit/83d25ea2ba540cc69cc64783e9f56aaed779013d))
* **grid:** keep an Alt+drag copy off its own original ([#5217](https://github.com/andymai/gridfinity-layout-tool/issues/5217)) ([136540b](https://github.com/andymai/gridfinity-layout-tool/commit/136540b4b3bc37e05fc672bf1b0a4bdc35493ed4))
* **layouts:** close the Layouts dialog on Escape and keep Tab inside it ([#5215](https://github.com/andymai/gridfinity-layout-tool/issues/5215)) ([50864df](https://github.com/andymai/gridfinity-layout-tool/commit/50864dfaffdc349e6f3ac31e618083c7fd8dfa53))
* **pwa:** keep stale-chunk recovery from falling through to the error screen ([#5204](https://github.com/andymai/gridfinity-layout-tool/issues/5204)) ([e583d54](https://github.com/andymai/gridfinity-layout-tool/commit/e583d54e0d118ea3af70b6cae5d53dba3bce8c96))
* **settings:** show every measured size and overflow in the chosen unit ([#5249](https://github.com/andymai/gridfinity-layout-tool/issues/5249)) ([0f4dc56](https://github.com/andymai/gridfinity-layout-tool/commit/0f4dc56bac43e192f151e8eed019deb3cc09de17))
* show layer heights in mm, and explain screws and the fit test where makers set them ([#5246](https://github.com/andymai/gridfinity-layout-tool/issues/5246)) ([ddfb065](https://github.com/andymai/gridfinity-layout-tool/commit/ddfb06577dff165806d5c893cb91d761bd9a8c25))
* **webgl:** show the 3D fallback when Safari loses the GL context ([#5233](https://github.com/andymai/gridfinity-layout-tool/issues/5233)) ([4d78361](https://github.com/andymai/gridfinity-layout-tool/commit/4d783610c78870de5f348aa4a69a595155edf3d8))

## [4.552.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.551.0...gridfinity-layout-tool-v4.552.0) (2026-11-23)


### Features

* **baseplate:** undo and redo on the baseplate page ([#5194](https://github.com/andymai/gridfinity-layout-tool/issues/5194)) ([d3c1b41](https://github.com/andymai/gridfinity-layout-tool/commit/d3c1b4122db687936247655bd58bb2908594add3))
* **layout-export:** show the support view after a layout ZIP export ([#5191](https://github.com/andymai/gridfinity-layout-tool/issues/5191)) ([b21b68b](https://github.com/andymai/gridfinity-layout-tool/commit/b21b68bfc979c4063bb1b116d5ac2c9490a6f5f1))
* **places:** add a note to an item and reorder items in the contents editor ([#5207](https://github.com/andymai/gridfinity-layout-tool/issues/5207)) ([ff3f5e5](https://github.com/andymai/gridfinity-layout-tool/commit/ff3f5e5f4f619a426ca405ed90be08148ac88382))
* **places:** open a bin from a /l/{id}/{slug}?bin={binId} link ([#5208](https://github.com/andymai/gridfinity-layout-tool/issues/5208)) ([42fb87f](https://github.com/andymai/gridfinity-layout-tool/commit/42fb87f0c0fc586e56be60610032c03f5eb8d2fb))
* **print-bed:** pick a printer to fill in the print bed size ([#5190](https://github.com/andymai/gridfinity-layout-tool/issues/5190)) ([5cf66f9](https://github.com/andymai/gridfinity-layout-tool/commit/5cf66f91908731bde89df0be206379e351247be6))


### Bug Fixes

* **a11y:** put visible text in three accessible names, and bring two e2e specs up to date ([#5206](https://github.com/andymai/gridfinity-layout-tool/issues/5206)) ([0a7b88b](https://github.com/andymai/gridfinity-layout-tool/commit/0a7b88b5292fffc77402c7d798e7b0e022d5bc75))
* **baseplate:** keep large corner radii and round detached rails to the plate's radius ([#5195](https://github.com/andymai/gridfinity-layout-tool/issues/5195)) ([cb769da](https://github.com/andymai/gridfinity-layout-tool/commit/cb769da0939ee5d0883b2e349aef6331a0186b50))
* **baseplate:** order every write to a saved baseplate design ([#5203](https://github.com/andymai/gridfinity-layout-tool/issues/5203)) ([3a09fd2](https://github.com/andymai/gridfinity-layout-tool/commit/3a09fd24cdecc5e97cadaf63c3d8f050aee15418))
* **designer:** apply each design update to the save queued before it ([#5202](https://github.com/andymai/gridfinity-layout-tool/issues/5202)) ([5e18f5f](https://github.com/andymai/gridfinity-layout-tool/commit/5e18f5f79152961ebc2ca1c4c43ad9482032ce3f))
* **generation:** emboss the offset on connector fit test coupons at large nozzles ([#5187](https://github.com/andymai/gridfinity-layout-tool/issues/5187)) ([3b15bb8](https://github.com/andymai/gridfinity-layout-tool/commit/3b15bb81790f3e2a3a4d72409554fd17f0c0f361))
* **generation:** run the lip's support chamfer down to thin walls ([#5186](https://github.com/andymai/gridfinity-layout-tool/issues/5186)) ([f28e6a4](https://github.com/andymai/gridfinity-layout-tool/commit/f28e6a4b20fbc360df8296be0781be19f3ff4215))
* **grid:** tell an empty grid to pick a gap while Find bins that fit is armed ([#5197](https://github.com/andymai/gridfinity-layout-tool/issues/5197)) ([40837f9](https://github.com/andymai/gridfinity-layout-tool/commit/40837f9f1dd223c3e3d8dfd7a1c4dc2691e49a2e))
* **header:** fold the planner's support links into the menu below 1100 px ([#5201](https://github.com/andymai/gridfinity-layout-tool/issues/5201)) ([79f61e8](https://github.com/andymai/gridfinity-layout-tool/commit/79f61e8c77b2db38185b2173123a33b3d7be302f))
* **keyboard:** undo and redo while a switch or slider has focus ([#5196](https://github.com/andymai/gridfinity-layout-tool/issues/5196)) ([32fee65](https://github.com/andymai/gridfinity-layout-tool/commit/32fee65bf46f13199eec3f21a01929bcaadaf50f))
* **places:** refresh Find after a pull and hold a reveal until the grid mounts ([#5200](https://github.com/andymai/gridfinity-layout-tool/issues/5200)) ([cb04d87](https://github.com/andymai/gridfinity-layout-tool/commit/cb04d87f949706dc5a28fedef8843af6d89a7628))
* **schema:** accept the values the app writes in bin design files ([#5189](https://github.com/andymai/gridfinity-layout-tool/issues/5189)) ([5db87ab](https://github.com/andymai/gridfinity-layout-tool/commit/5db87ab3e65006f018e39c6bb2979dae682f2b07))
* **sync:** keep an overhang whose taper band rises past 350 mm ([#5199](https://github.com/andymai/gridfinity-layout-tool/issues/5199)) ([13d6adb](https://github.com/andymai/gridfinity-layout-tool/commit/13d6adbe937a4d737d222c18a7513284dd9c15f3))
* **sync:** retry a download that failed for a passing reason on the next pull ([#5188](https://github.com/andymai/gridfinity-layout-tool/issues/5188)) ([f6c11c2](https://github.com/andymai/gridfinity-layout-tool/commit/f6c11c294a85e61e4af9d08fb7345089badbc455))
* **sync:** write a burst of local changes together, and share pending-count reads ([#5183](https://github.com/andymai/gridfinity-layout-tool/issues/5183)) ([2551496](https://github.com/andymai/gridfinity-layout-tool/commit/2551496bde508cf269492a75280daffb2aefed5a))


### Performance

* **generation:** cut a kumiko lattice's corner cells as prisms on flat facets ([#5205](https://github.com/andymai/gridfinity-layout-tool/issues/5205)) ([d6ffa1f](https://github.com/andymai/gridfinity-layout-tool/commit/d6ffa1fc3de701cec8afe5106ecf5aebb2bdb672))
* **generation:** move to occt-wasm 5.18.1 ([#5192](https://github.com/andymai/gridfinity-layout-tool/issues/5192)) ([266ad1c](https://github.com/andymai/gridfinity-layout-tool/commit/266ad1c6c0083169948f53a3380750be4a081cc3))
* **generation:** move to occt-wasm 5.18.2 ([#5198](https://github.com/andymai/gridfinity-layout-tool/issues/5198)) ([14e38ab](https://github.com/andymai/gridfinity-layout-tool/commit/14e38ab5da9edc4f25b205a2c93dc8aba7c2f47d))

## [4.551.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.550.0...gridfinity-layout-tool-v4.551.0) (2026-11-22)


### Features

* **cutouts:** drag a library item from the tab onto the board ([#5172](https://github.com/andymai/gridfinity-layout-tool/issues/5172)) ([ad0956b](https://github.com/andymai/gridfinity-layout-tool/commit/ad0956b0b851e749494a47b22a7b558069c16454))
* **cutouts:** export and import a whole library folder as one file ([#5177](https://github.com/andymai/gridfinity-layout-tool/issues/5177)) ([09a2a94](https://github.com/andymai/gridfinity-layout-tool/commit/09a2a94196c0fc30a70e0a63191f958529f866b4))
* **sync:** audit every synced kind in sync-admin, cutout library included ([#5174](https://github.com/andymai/gridfinity-layout-tool/issues/5174)) ([6420343](https://github.com/andymai/gridfinity-layout-tool/commit/64203431a88e1826f3b52fede3835f6955b690bc))


### Bug Fixes

* **content:** commit the regenerated privacy page with the Ask AI section ([#5173](https://github.com/andymai/gridfinity-layout-tool/issues/5173)) ([c9cf70d](https://github.com/andymai/gridfinity-layout-tool/commit/c9cf70dcb437f72bc1f7f8603532e03e77725788))
* **generation:** emboss the offset on each label fit test coupon ([#5184](https://github.com/andymai/gridfinity-layout-tool/issues/5184)) ([d513a7b](https://github.com/andymai/gridfinity-layout-tool/commit/d513a7be294976bb62bce2cec5430fc23720c023))
* **pwa:** serve the root icons that browsers ask for, and cache icons for a week ([#5179](https://github.com/andymai/gridfinity-layout-tool/issues/5179)) ([a6912ba](https://github.com/andymai/gridfinity-layout-tool/commit/a6912baca63849738e289b495f3d1db4118fc310))
* **sync:** log which compartments rule rejects a design push ([#5178](https://github.com/andymai/gridfinity-layout-tool/issues/5178)) ([46fff56](https://github.com/andymai/gridfinity-layout-tool/commit/46fff56e5d6a7405f2bed4bb823f1049d4f9f446))
* **sync:** make sync-admin's blob deletes run with the current Vercel CLI ([#5181](https://github.com/andymai/gridfinity-layout-tool/issues/5181)) ([70d1a51](https://github.com/andymai/gridfinity-layout-tool/commit/70d1a5189c24a8db55dca455ec8b74ca2a4ee4cc))
* **sync:** stop retrying after a firewall challenge, and offer a reload ([#5180](https://github.com/andymai/gridfinity-layout-tool/issues/5180)) ([31bf674](https://github.com/andymai/gridfinity-layout-tool/commit/31bf674b11ae0b815445481bb6557b8a918de8e6))


### Performance

* **build:** load the startup code as six files, and cap startup files in CI ([#5175](https://github.com/andymai/gridfinity-layout-tool/issues/5175)) ([f828161](https://github.com/andymai/gridfinity-layout-tool/commit/f82816145948e0c18fe55bcb4fc0003a5115ece4))
* **pwa:** precache only the images that startup code imports ([#5176](https://github.com/andymai/gridfinity-layout-tool/issues/5176)) ([2303cf5](https://github.com/andymai/gridfinity-layout-tool/commit/2303cf5604c8d8fbdc44247f243fea024e9843ec))

## [4.550.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.549.0...gridfinity-layout-tool-v4.550.0) (2026-11-22)


### Features

* **cutouts:** save cutouts to a library and place them in any bin ([#5167](https://github.com/andymai/gridfinity-layout-tool/issues/5167)) ([5bac6e7](https://github.com/andymai/gridfinity-layout-tool/commit/5bac6e74c792ae42cfce5459726da1bcc27a7cec))
* **cutouts:** straighten scans on import and make their edges easy to fix ([#5159](https://github.com/andymai/gridfinity-layout-tool/issues/5159)) ([ae8ecb0](https://github.com/andymai/gridfinity-layout-tool/commit/ae8ecb02584c6dc37ef76fbbb4b3b8050d335848))
* **docs:** add a page menu to copy a docs page or open it in Claude or ChatGPT ([#5161](https://github.com/andymai/gridfinity-layout-tool/issues/5161)) ([77e2d7f](https://github.com/andymai/gridfinity-layout-tool/commit/77e2d7f2bbdbce703b7208da57c9952b2e69db44))
* **docs:** add the Ask AI endpoint behind a kill switch ([#5156](https://github.com/andymai/gridfinity-layout-tool/issues/5156)) ([42b3f8c](https://github.com/andymai/gridfinity-layout-tool/commit/42b3f8cc0170aec122b9aac3296e0918d7faddac))
* **docs:** add the Ask AI golden-set eval, and tune the prompt from its misses ([#5166](https://github.com/andymai/gridfinity-layout-tool/issues/5166)) ([2f74b05](https://github.com/andymai/gridfinity-layout-tool/commit/2f74b05fe63afca2f5552d293021fd45c1f080da))
* **docs:** add the Ask AI panel, hidden until launch ([#5157](https://github.com/andymai/gridfinity-layout-tool/issues/5157)) ([b5dcd10](https://github.com/andymai/gridfinity-layout-tool/commit/b5dcd108277e3fe8f8297d122e223b073c8ca4f8))
* **docs:** publish llms.txt and a Markdown copy of each docs page ([#5154](https://github.com/andymai/gridfinity-layout-tool/issues/5154)) ([b8319b1](https://github.com/andymai/gridfinity-layout-tool/commit/b8319b1f7d4ba032f8278f2221540f091ad8169d))
* **docs:** show Ask AI to every reader, and say what a question sends ([#5163](https://github.com/andymai/gridfinity-layout-tool/issues/5163)) ([3f84e41](https://github.com/andymai/gridfinity-layout-tool/commit/3f84e41c66b13d60568514b74b0be83e431320ce))


### Bug Fixes

* **api:** answer in the question's language, skip person profiles, and drop refused turns from Ask AI ([#5168](https://github.com/andymai/gridfinity-layout-tool/issues/5168)) ([f8b12b5](https://github.com/andymai/gridfinity-layout-tool/commit/f8b12b574661d5346023b7880cbcdba1adb18ce0))
* **api:** let Ask AI take requests from every domain of a deployment ([#5158](https://github.com/andymai/gridfinity-layout-tool/issues/5158)) ([5dc327a](https://github.com/andymai/gridfinity-layout-tool/commit/5dc327ae23bd71df973040c10d582e8be010d2d2))
* **docs:** add code copy, stop the kill-switch flash, and tame the Ask AI live region ([#5169](https://github.com/andymai/gridfinity-layout-tool/issues/5169)) ([d2f37d8](https://github.com/andymai/gridfinity-layout-tool/commit/d2f37d84564ce6b06e1576862b915e7378b81a84))

## [4.549.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.548.0...gridfinity-layout-tool-v4.549.0) (2026-11-21)


### Features

* **cutouts:** lean a pocket up to 80° and show its opening ([#5150](https://github.com/andymai/gridfinity-layout-tool/issues/5150)) ([7887d55](https://github.com/andymai/gridfinity-layout-tool/commit/7887d55f6e78d93a7978bccb7be974a43e4352c1))


### Bug Fixes

* **bin-designer:** split overhang feet at the main feet's seams ([#5147](https://github.com/andymai/gridfinity-layout-tool/issues/5147)) ([51b9dbf](https://github.com/andymai/gridfinity-layout-tool/commit/51b9dbf264d7dcd80442dddfdfbb1345324e2942)), closes [#5140](https://github.com/andymai/gridfinity-layout-tool/issues/5140)
* **cutouts:** keep a dragged selection's spacing with snapping on ([#5148](https://github.com/andymai/gridfinity-layout-tool/issues/5148)) ([30fd826](https://github.com/andymai/gridfinity-layout-tool/commit/30fd8267c356908fd0fc977d54efb762383f31b3))
* **cutouts:** measure a turned cutout by its outline when it moves ([#5146](https://github.com/andymai/gridfinity-layout-tool/issues/5146)) ([5e10a92](https://github.com/andymai/gridfinity-layout-tool/commit/5e10a926d2545076e1df1028a4a53d080d81cc86))
* **cutouts:** pan the cut editor with a middle-drag ([#5145](https://github.com/andymai/gridfinity-layout-tool/issues/5145)) ([4cb54a6](https://github.com/andymai/gridfinity-layout-tool/commit/4cb54a64e04edd172ffe63db52b6772093c84629)), closes [#5141](https://github.com/andymai/gridfinity-layout-tool/issues/5141)
* **cutouts:** put a turned cutout's size labels beside its edges ([#5149](https://github.com/andymai/gridfinity-layout-tool/issues/5149)) ([a1689a5](https://github.com/andymai/gridfinity-layout-tool/commit/a1689a5e24e2ae60ac1fc11010ae776e97808a51))

## [4.548.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.547.1...gridfinity-layout-tool-v4.548.0) (2026-11-20)


### Features

* **baseplate:** add magnet pop-out holes ([#5053](https://github.com/andymai/gridfinity-layout-tool/issues/5053)) ([5ceb0e8](https://github.com/andymai/gridfinity-layout-tool/commit/5ceb0e8afc11c294a75eb5d732986cb92eb05179))
* **dividers:** add a piece fit and a divider fit test ([#5133](https://github.com/andymai/gridfinity-layout-tool/issues/5133)) ([e3d0176](https://github.com/andymai/gridfinity-layout-tool/commit/e3d01766b57cbab65519bc431d0773f03a238456))
* **dividers:** let the interior fillet work with removable dividers ([#5136](https://github.com/andymai/gridfinity-layout-tool/issues/5136)) ([857b4ca](https://github.com/andymai/gridfinity-layout-tool/commit/857b4ca60e6b7cde046599ac3f7febb32f7b84ef))
* **magnets:** set magnet diameters in 0.05 mm steps ([#5139](https://github.com/andymai/gridfinity-layout-tool/issues/5139)) ([b07ec0d](https://github.com/andymai/gridfinity-layout-tool/commit/b07ec0d2a54944e880484c1bebb3c0bf95eee30b))


### Bug Fixes

* **wall-cutouts:** carry each outer cutout through the dividers in its path ([#5134](https://github.com/andymai/gridfinity-layout-tool/issues/5134)) ([7fdef30](https://github.com/andymai/gridfinity-layout-tool/commit/7fdef303aadcc473445e0e0b9851ffc0d4086413))

## [4.547.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.547.0...gridfinity-layout-tool-v4.547.1) (2026-11-19)


### Bug Fixes

* **baseplate:** cut eco reliefs into detached margin rails, and keep seam tongues on full walls ([#5131](https://github.com/andymai/gridfinity-layout-tool/issues/5131)) ([1e0a0a2](https://github.com/andymai/gridfinity-layout-tool/commit/1e0a0a21e151efdffa98c1b0d389564db3754fb0))
* **bin-designer:** show the whole blank-caption placeholder in its field ([#5122](https://github.com/andymai/gridfinity-layout-tool/issues/5122)) ([6afb89b](https://github.com/andymai/gridfinity-layout-tool/commit/6afb89b13e845c1a9c9355ae531b969d213e70a5))
* **cqrs:** run one retry pass at a time, and track entries by identity ([#5129](https://github.com/andymai/gridfinity-layout-tool/issues/5129)) ([f7add5f](https://github.com/andymai/gridfinity-layout-tool/commit/f7add5f966212b84e15cb5aeb7f9ce176cdf52b7))
* **design-linking:** keep a layout resize of a linked imported bin ([#5124](https://github.com/andymai/gridfinity-layout-tool/issues/5124)) ([6235c8b](https://github.com/andymai/gridfinity-layout-tool/commit/6235c8bae414683502365433752f4ec348e06914))
* **dividers:** cut the interior wall cutout into removable divider pieces ([#5130](https://github.com/andymai/gridfinity-layout-tool/issues/5130)) ([aaca6b5](https://github.com/andymai/gridfinity-layout-tool/commit/aaca6b508541d273d2d9af37446829469c26c966))
* **dividers:** show the fit tolerance to two decimals ([#5132](https://github.com/andymai/gridfinity-layout-tool/issues/5132)) ([6cf72d4](https://github.com/andymai/gridfinity-layout-tool/commit/6cf72d4a403d199519906d1e37c23a7661e6afbd))
* **inspector:** stop suggesting an STL link in bin notes ([#5125](https://github.com/andymai/gridfinity-layout-tool/issues/5125)) ([9a70369](https://github.com/andymai/gridfinity-layout-tool/commit/9a703699e799dbc98dc55646c942d82cca76ed83))
* **layers:** turn off Fill with a size while Slanted row is on ([#5121](https://github.com/andymai/gridfinity-layout-tool/issues/5121)) ([593614c](https://github.com/andymai/gridfinity-layout-tool/commit/593614ceefda3789aebd8f70834a953d8bbdb751))
* **lid:** say what the hinge fit sets: the gap around each knuckle ([#5118](https://github.com/andymai/gridfinity-layout-tool/issues/5118)) ([7bf2255](https://github.com/andymai/gridfinity-layout-tool/commit/7bf2255527841d0a2c2e30a9d0bafc378dba229d))
* **measure:** probe wall thickness from the clicked face, not a snapped edge ([#5127](https://github.com/andymai/gridfinity-layout-tool/issues/5127)) ([e2212be](https://github.com/andymai/gridfinity-layout-tool/commit/e2212be39e59a13a37f48b819f8ed04fccbced3a))
* **preview:** label a measured drawer's height as measured in the 3D preview ([#5117](https://github.com/andymai/gridfinity-layout-tool/issues/5117)) ([b7db7c2](https://github.com/andymai/gridfinity-layout-tool/commit/b7db7c20f07d505d397430dc74b3570bca50e841))
* **type:** show the thin-letter warning, judged against the print nozzle ([#5120](https://github.com/andymai/gridfinity-layout-tool/issues/5120)) ([9cf9172](https://github.com/andymai/gridfinity-layout-tool/commit/9cf9172bc6690230dac130d7add65f3d61faca80))

## [4.547.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.546.0...gridfinity-layout-tool-v4.547.0) (2026-11-18)


### Features

* **help:** link panel group headers to their docs sections ([#5116](https://github.com/andymai/gridfinity-layout-tool/issues/5116)) ([31f2023](https://github.com/andymai/gridfinity-layout-tool/commit/31f2023e0b51d9369d24a6bac852d6949ad115d0))


### Bug Fixes

* **baseplate:** let a solid-floor plate take the magnet-hole chamfer ([#5111](https://github.com/andymai/gridfinity-layout-tool/issues/5111)) ([9285bea](https://github.com/andymai/gridfinity-layout-tool/commit/9285beae6253be90da45c1d76447395caf7aed5f))
* **bin-designer:** start new cutouts with 0.4 mm of clearance ([#5107](https://github.com/andymai/gridfinity-layout-tool/issues/5107)) ([f5c130d](https://github.com/andymai/gridfinity-layout-tool/commit/f5c130daf398c1595741ce20725a8f18d8ec8603))
* **drawer-shape:** grow the drawer for an imported outline on Apply, not before ([#5114](https://github.com/andymai/gridfinity-layout-tool/issues/5114)) ([3853c6a](https://github.com/andymai/gridfinity-layout-tool/commit/3853c6a75b56e402d2abd3c91aa88df8c8f013c0))
* **hooks:** run each Claude Code hook from the repo root ([#5104](https://github.com/andymai/gridfinity-layout-tool/issues/5104)) ([81126b6](https://github.com/andymai/gridfinity-layout-tool/commit/81126b680605fffb7fcb277653febe127c4c2a3e))
* **layers:** count only the cells Fill gaps can use, and describe what it places ([#5112](https://github.com/andymai/gridfinity-layout-tool/issues/5112)) ([55fc575](https://github.com/andymai/gridfinity-layout-tool/commit/55fc5757983a42ac6564a857ace80b2aaa50e005))
* **layout:** count an imported bin as one piece, as the ZIP exports it ([#5113](https://github.com/andymai/gridfinity-layout-tool/issues/5113)) ([5cedf13](https://github.com/andymai/gridfinity-layout-tool/commit/5cedf130e224e1a4267724f5c60864a3ac4a3ec8))
* **layout:** list only bin heights the editor can make in Fit bins to your drawer ([#5108](https://github.com/andymai/gridfinity-layout-tool/issues/5108)) ([0bee317](https://github.com/andymai/gridfinity-layout-tool/commit/0bee317184aff2b3c28e36152827bd45186ea8d3))
* **layout:** offer the half-unit fit after a drawer link and refit its padding ([#5109](https://github.com/andymai/gridfinity-layout-tool/issues/5109)) ([7620433](https://github.com/andymai/gridfinity-layout-tool/commit/7620433745581bb0d561ae0b735c2a526d38b8a7))
* **settings:** point the bin defaults hint at the designer button, not the palette ([#5115](https://github.com/andymai/gridfinity-layout-tool/issues/5115)) ([b002920](https://github.com/andymai/gridfinity-layout-tool/commit/b002920cd1288940248c1617b5ce9ba19e9f8a76))

## [4.546.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.545.0...gridfinity-layout-tool-v4.546.0) (2026-11-18)


### Features

* **api:** send server warning and error logs to PostHog Logs ([#5095](https://github.com/andymai/gridfinity-layout-tool/issues/5095)) ([e5d6b58](https://github.com/andymai/gridfinity-layout-tool/commit/e5d6b58fb63008f61bb57c6e347e1dbdec22c5c1))
* **content:** add a Gridfinity label maker landing page ([#5094](https://github.com/andymai/gridfinity-layout-tool/issues/5094)) ([712d905](https://github.com/andymai/gridfinity-layout-tool/commit/712d905332406e12885a5cc8d60f8fc6e89bb321))
* **labels:** make label-maker labels from a pasted list ([#5090](https://github.com/andymai/gridfinity-layout-tool/issues/5090)) ([1e6e8e4](https://github.com/andymai/gridfinity-layout-tool/commit/1e6e8e4f2e6b4429421cde92c51bcf01614e3e6c))
* **labels:** open the label maker on its own page at /labels ([#5093](https://github.com/andymai/gridfinity-layout-tool/issues/5093)) ([df0b413](https://github.com/andymai/gridfinity-layout-tool/commit/df0b41361226dd96d08db593deecbf5adaddee97))

## [4.545.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.544.3...gridfinity-layout-tool-v4.545.0) (2026-11-17)


### Features

* **analytics:** test the bin designer as the landing page at / ([#5085](https://github.com/andymai/gridfinity-layout-tool/issues/5085)) ([49fcc0e](https://github.com/andymai/gridfinity-layout-tool/commit/49fcc0eb713b252105dbd413f2f220340e886b70))


### Bug Fixes

* **sync:** log why the server rejects a sync payload ([#5083](https://github.com/andymai/gridfinity-layout-tool/issues/5083)) ([022e691](https://github.com/andymai/gridfinity-layout-tool/commit/022e691aa95323b63e11ba396acd7a28d2dd5ce3))

## [4.544.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.544.2...gridfinity-layout-tool-v4.544.3) (2026-11-17)


### Bug Fixes

* **share:** match a share update against the blob's strong ETag ([#5082](https://github.com/andymai/gridfinity-layout-tool/issues/5082)) ([2320940](https://github.com/andymai/gridfinity-layout-tool/commit/2320940614dbbd16f544c570ee837c0e4befa050))
* **sync:** do not save a pulled layout again or send it back ([#5078](https://github.com/andymai/gridfinity-layout-tool/issues/5078)) ([3e6bcf8](https://github.com/andymai/gridfinity-layout-tool/commit/3e6bcf860f9110800b5b2b9f20b8188f9c3aa8aa))
* **sync:** keep the pulled modifiedAt on baseplates and bin designs ([#5079](https://github.com/andymai/gridfinity-layout-tool/issues/5079)) ([3e62a25](https://github.com/andymai/gridfinity-layout-tool/commit/3e62a25b7aa89a9c87311834c00ad075810274df))
* **sync:** stamp an edit after the copy it changes ([#5081](https://github.com/andymai/gridfinity-layout-tool/issues/5081)) ([4b0854e](https://github.com/andymai/gridfinity-layout-tool/commit/4b0854e08bc167512aee1cb2877f9093029a5747))

## [4.544.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.544.1...gridfinity-layout-tool-v4.544.2) (2026-11-17)


### Bug Fixes

* **bin-designer:** replace values in post-write syncs instead of writing into them ([#5075](https://github.com/andymai/gridfinity-layout-tool/issues/5075)) ([8a7c210](https://github.com/andymai/gridfinity-layout-tool/commit/8a7c210a3efd9c1af83836feb5a901a753a17fef))
* **three-preview:** serve 3D label fonts from our own copy ([#5076](https://github.com/andymai/gridfinity-layout-tool/issues/5076)) ([91d598b](https://github.com/andymai/gridfinity-layout-tool/commit/91d598ba5f0e2626ae808435b71e6ba64e410235))

## [4.544.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.544.0...gridfinity-layout-tool-v4.544.1) (2026-11-16)


### Bug Fixes

* **baseplate:** clear the old rectangle when a plate gets an outline ([#5060](https://github.com/andymai/gridfinity-layout-tool/issues/5060)) ([e3967b7](https://github.com/andymai/gridfinity-layout-tool/commit/e3967b7c3d4503e579d50c81c1c84a191d343dfb))

## [4.544.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.543.1...gridfinity-layout-tool-v4.544.0) (2026-11-16)


### Features

* **baseplate:** add crush ribs to underside mounting magnets ([#5054](https://github.com/andymai/gridfinity-layout-tool/issues/5054)) ([28d89ee](https://github.com/andymai/gridfinity-layout-tool/commit/28d89eeb50326d56df5a746476597f9a3691e380))
* **bin-designer:** add finger groove pull to sliding lids ([#5044](https://github.com/andymai/gridfinity-layout-tool/issues/5044)) ([cd9faab](https://github.com/andymai/gridfinity-layout-tool/commit/cd9faabd119c27a3e8f169e90bfb21a339582236))


### Bug Fixes

* **bin-designer:** backfill the cutout fields the design schema leaves optional ([#5057](https://github.com/andymai/gridfinity-layout-tool/issues/5057)) ([04ff6aa](https://github.com/andymai/gridfinity-layout-tool/commit/04ff6aa8c1ed22b8dbcf8f002af6bd8a7ef3a3d1))
* **bin-designer:** cut wall cutouts up through the extra wall height ([#5051](https://github.com/andymai/gridfinity-layout-tool/issues/5051)) ([e1e9f6f](https://github.com/andymai/gridfinity-layout-tool/commit/e1e9f6f875b281deaf2244d0c8513aba5a401c90))
* **bin-designer:** keep a finger scoop smooth beside wall cutouts that miss it ([#5056](https://github.com/andymai/gridfinity-layout-tool/issues/5056)) ([f78efa2](https://github.com/andymai/gridfinity-layout-tool/commit/f78efa21f58132ccda8d7e4538996e2a487f2eab))
* **layout:** migrate imported baseplate params into a copy ([#5050](https://github.com/andymai/gridfinity-layout-tool/issues/5050)) ([9d227ab](https://github.com/andymai/gridfinity-layout-tool/commit/9d227ab514884e1dcae4ba282cb4192789dd9abc))

## [4.543.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.543.0...gridfinity-layout-tool-v4.543.1) (2026-11-14)


### Bug Fixes

* **baseplate:** invert the connectors on detached margin seams ([#5039](https://github.com/andymai/gridfinity-layout-tool/issues/5039)) ([3eeb7c5](https://github.com/andymai/gridfinity-layout-tool/commit/3eeb7c598f7213b2c308b0f2cfa7cd405ceb40f0))
* **bin-designer:** keep multi-color on split bins in the preview and 3MF export ([#5040](https://github.com/andymai/gridfinity-layout-tool/issues/5040)) ([dd04362](https://github.com/andymai/gridfinity-layout-tool/commit/dd04362acac1a77ede45c40d545c85d47828514b))

## [4.543.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.542.0...gridfinity-layout-tool-v4.543.0) (2026-11-13)


### Features

* **scan:** put traced outlines on the tool's true edge ([#5032](https://github.com/andymai/gridfinity-layout-tool/issues/5032)) ([e3d47c1](https://github.com/andymai/gridfinity-layout-tool/commit/e3d47c19ca8af2bae276bc3a88aa938ecee17316))
* **scan:** read tool sizes from a plain sheet of paper under the tools ([#5031](https://github.com/andymai/gridfinity-layout-tool/issues/5031)) ([d77a215](https://github.com/andymai/gridfinity-layout-tool/commit/d77a215cff56d8e86fa58da38fea441629276d2c))
* **scan:** tell makers to shoot from high up and zoom in ([#5033](https://github.com/andymai/gridfinity-layout-tool/issues/5033)) ([87e326d](https://github.com/andymai/gridfinity-layout-tool/commit/87e326d3638bc75405f93ab6d06efde33d950c6c))

## [4.542.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.541.0...gridfinity-layout-tool-v4.542.0) (2026-11-13)


### Features

* **bin-designer:** add a per-design switch to print an oversized bin in one piece ([#5019](https://github.com/andymai/gridfinity-layout-tool/issues/5019)) ([9236091](https://github.com/andymai/gridfinity-layout-tool/commit/92360915ff23477b661d0d1b7d4eec4c939cfb3e))
* **docs:** count docs page views with Vercel Web Analytics ([#5028](https://github.com/andymai/gridfinity-layout-tool/issues/5028)) ([8603685](https://github.com/andymai/gridfinity-layout-tool/commit/860368544dc2fa852c047b657612fbc87ad76f1e))
* **docs:** give the docs the app's look and a clear way back to the app ([#5029](https://github.com/andymai/gridfinity-layout-tool/issues/5029)) ([5e4ef84](https://github.com/andymai/gridfinity-layout-tool/commit/5e4ef844ebc56baa25e6b8e528a037f362bb9586))


### Bug Fixes

* **generation:** build notched lips that the Nesting body can simplify ([#5020](https://github.com/andymai/gridfinity-layout-tool/issues/5020)) ([f33f53a](https://github.com/andymai/gridfinity-layout-tool/commit/f33f53ab971d55a5c69677425973b685f675af4c))
* **generation:** keep the colour tags on a Nesting body ([#5021](https://github.com/andymai/gridfinity-layout-tool/issues/5021)) ([4de57cd](https://github.com/andymai/gridfinity-layout-tool/commit/4de57cd022159976771c5c8a2a51a6dec9cd8383))
* **generation:** report an out-of-memory export as such and stop without a rerun ([#5017](https://github.com/andymai/gridfinity-layout-tool/issues/5017)) ([4707154](https://github.com/andymai/gridfinity-layout-tool/commit/470715497e60c0c09468e039874102650ba7862a))
* **i18n:** tell makers how to glue lid magnets so the lid closes one way round ([#5027](https://github.com/andymai/gridfinity-layout-tool/issues/5027)) ([1efbcb7](https://github.com/andymai/gridfinity-layout-tool/commit/1efbcb73b1a726c46be8247086bcd5c0dfe4d5ce))
* **i18n:** tell makers that each lid magnet must pull toward the bin magnet ([#5025](https://github.com/andymai/gridfinity-layout-tool/issues/5025)) ([f673270](https://github.com/andymai/gridfinity-layout-tool/commit/f673270ec4d571b619438e9bebbac38eedc5f524))
* **storage:** run layout library writes one at a time so overlaps keep every change ([#5015](https://github.com/andymai/gridfinity-layout-tool/issues/5015)) ([4897353](https://github.com/andymai/gridfinity-layout-tool/commit/4897353c54a2e532bb40b2573d60fad7628340fe))
* **undo:** name and count what each undo and toast really did ([#5014](https://github.com/andymai/gridfinity-layout-tool/issues/5014)) ([1a7d46f](https://github.com/andymai/gridfinity-layout-tool/commit/1a7d46ffa06eaa83f7034f6750ac15f949f67c60))

## [4.541.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.540.0...gridfinity-layout-tool-v4.541.0) (2026-11-12)


### Features

* **pwa:** offer an install button after export and in Settings ([#4954](https://github.com/andymai/gridfinity-layout-tool/issues/4954)) ([ad4334b](https://github.com/andymai/gridfinity-layout-tool/commit/ad4334bb09ad108aea730b28335d1f2a73a9a2fc))
* **pwa:** richer install dialog and app shortcuts ([#4952](https://github.com/andymai/gridfinity-layout-tool/issues/4952)) ([ae83531](https://github.com/andymai/gridfinity-layout-tool/commit/ae835319203b3c6419aeb35e7c8aa41eacde344a))


### Bug Fixes

* **ci:** make the coverage run on main pass again ([#5007](https://github.com/andymai/gridfinity-layout-tool/issues/5007)) ([1c126cf](https://github.com/andymai/gridfinity-layout-tool/commit/1c126cf08b9178c459edcab3b204d0530a870ebd))
* **command-palette:** keep the footer one height with a shortcut badge or the count ([#5009](https://github.com/andymai/gridfinity-layout-tool/issues/5009)) ([5792931](https://github.com/andymai/gridfinity-layout-tool/commit/57929311d6be9e19258e2b05b30de78829e41c5d))
* **deps:** clear the OSV and toolchain advisories on main ([#5008](https://github.com/andymai/gridfinity-layout-tool/issues/5008)) ([dc26c9d](https://github.com/andymai/gridfinity-layout-tool/commit/dc26c9d4631af701ff02cca2fc00690259cf09f3))
* **i18n:** one phrase for the quick label header, named avatars, and five plural counts ([#5011](https://github.com/andymai/gridfinity-layout-tool/issues/5011)) ([6ab1903](https://github.com/andymai/gridfinity-layout-tool/commit/6ab1903417224f3d150ac1f3af48eacd065707cc))
* **ui:** seven small fixes to popovers, history rows, presence, the Soon pill, IME input and the palette footer ([#5006](https://github.com/andymai/gridfinity-layout-tool/issues/5006)) ([447a92a](https://github.com/andymai/gridfinity-layout-tool/commit/447a92a3a0fda23e539bc2a740409035fdfe2bd3))


### Performance

* **bins:** stash, delete and restore many bins in one command, and keep pairs together ([#5012](https://github.com/andymai/gridfinity-layout-tool/issues/5012)) ([71b1bda](https://github.com/andymai/gridfinity-layout-tool/commit/71b1bdab490f0b75b6391d99434f2eb5014f992e))

## [4.540.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.539.0...gridfinity-layout-tool-v4.540.0) (2026-11-12)


### Features

* **analytics:** measure install availability and installed-app use ([#4950](https://github.com/andymai/gridfinity-layout-tool/issues/4950)) ([d4731f0](https://github.com/andymai/gridfinity-layout-tool/commit/d4731f0595190227a900a440749556059660bc78))
* **docs:** open /docs on the first docs page, with an overview clip ([#4951](https://github.com/andymai/gridfinity-layout-tool/issues/4951)) ([88f031a](https://github.com/andymai/gridfinity-layout-tool/commit/88f031a27bb3d2875ef0eb411bc2cbbf8a045ede))


### Bug Fixes

* **analytics:** keep display_mode on events after an idle gap ([#4955](https://github.com/andymai/gridfinity-layout-tool/issues/4955)) ([4f67964](https://github.com/andymai/gridfinity-layout-tool/commit/4f679646980128bb07e95d92282064005e9631fe))
* **bin-designer:** keep a claimed variant row inside the panel ([#4981](https://github.com/andymai/gridfinity-layout-tool/issues/4981)) ([e57c72a](https://github.com/andymai/gridfinity-layout-tool/commit/e57c72aa52e3c83f5fd512f269f864c2572b057d))
* **bin-designer:** take the layout's units when a design opens ([#4957](https://github.com/andymai/gridfinity-layout-tool/issues/4957)) ([c7250c1](https://github.com/andymai/gridfinity-layout-tool/commit/c7250c1359529455800b506a01e8772b4e6d66da))
* **bin-designer:** take the Y grid pitch from the layout ([#4958](https://github.com/andymai/gridfinity-layout-tool/issues/4958)) ([a0c08a4](https://github.com/andymai/gridfinity-layout-tool/commit/a0c08a4dbfad5ab99953c42bc769a389b5d8e78e))
* **cloud-share:** upload a change that waits for an upload in flight to its share ([#4968](https://github.com/andymai/gridfinity-layout-tool/issues/4968)) ([b95681f](https://github.com/andymai/gridfinity-layout-tool/commit/b95681f311e8ff4c4960ff81fcf6f9072a983b23)), closes [#4961](https://github.com/andymai/gridfinity-layout-tool/issues/4961)
* **collab:** import collaborators' edits after this browser's own edit ([#4962](https://github.com/andymai/gridfinity-layout-tool/issues/4962)) ([62a081f](https://github.com/andymai/gridfinity-layout-tool/commit/62a081fa45816e5ae309c10de8518c496456bc02))
* **collab:** keep the owner's design ids in a room and a visitor's own in its copy ([#4969](https://github.com/andymai/gridfinity-layout-tool/issues/4969)) ([c056a92](https://github.com/andymai/gridfinity-layout-tool/commit/c056a92477e0983602aa0fc60d078fb501e261bb)), closes [#4961](https://github.com/andymai/gridfinity-layout-tool/issues/4961)
* **collab:** save collaborators' edits and keep the newer room on join ([#4959](https://github.com/andymai/gridfinity-layout-tool/issues/4959)) ([fd28fe1](https://github.com/andymai/gridfinity-layout-tool/commit/fd28fe181b021c453d4b9c034b3c6e767fb32f19))
* **community:** order similar designs like the gallery and check the prints count ([#4986](https://github.com/andymai/gridfinity-layout-tool/issues/4986)) ([4c6f84c](https://github.com/andymai/gridfinity-layout-tool/commit/4c6f84c93c9fac70c79a35681c97905600263d78))
* **community:** sort the gallery by print count on "Most printed" ([#4974](https://github.com/andymai/gridfinity-layout-tool/issues/4974)) ([e5c7cc3](https://github.com/andymai/gridfinity-layout-tool/commit/e5c7cc3ef6585e07a7ed1e08fba2f80f06f32749))
* **design-system:** keep the typed label when Enter is pressed ([#4984](https://github.com/andymai/gridfinity-layout-tool/issues/4984)) ([1d30b91](https://github.com/andymai/gridfinity-layout-tool/commit/1d30b913fc20f58eba03262a374834ca31e7c4c2))
* **generation:** keep embossed tab text full height on thin walls ([#4945](https://github.com/andymai/gridfinity-layout-tool/issues/4945)) ([94a3f13](https://github.com/andymai/gridfinity-layout-tool/commit/94a3f13786d6237fe96137ef9e1b294ba9d5298b))
* **generation:** treat Safari's refused cross-origin kernel import as a stale asset ([#4966](https://github.com/andymai/gridfinity-layout-tool/issues/4966)) ([c305517](https://github.com/andymai/gridfinity-layout-tool/commit/c305517dacadf39febaae01249daa4eb280e0619)), closes [#4940](https://github.com/andymai/gridfinity-layout-tool/issues/4940)
* **grid-editor:** centre the selection toolbar over the selection ([#4991](https://github.com/andymai/gridfinity-layout-tool/issues/4991)) ([611858e](https://github.com/andymai/gridfinity-layout-tool/commit/611858edc3ae28d47eb42c52ef8db0cacaaeec76))
* **grid-editor:** keep row and column numbers above hovered bins ([#4990](https://github.com/andymai/gridfinity-layout-tool/issues/4990)) ([d1e2544](https://github.com/andymai/gridfinity-layout-tool/commit/d1e25449cd7b4a8591ab94f3bf94c8e609cc427c))
* **grid-editor:** one dialog for turning off half-grid mode, from every entry point ([#4982](https://github.com/andymai/gridfinity-layout-tool/issues/4982)) ([52b3ad3](https://github.com/andymai/gridfinity-layout-tool/commit/52b3ad35b13f69975d75ae3ae73a71b375d87e1b))
* **i18n:** correct twelve messages and translate the hard-coded ones ([#4993](https://github.com/andymai/gridfinity-layout-tool/issues/4993)) ([1c20bc9](https://github.com/andymai/gridfinity-layout-tool/commit/1c20bc9bc8b3f218c238a7b260fefe419982ec48))
* **scripts:** look up doc references in a token set before scanning the haystack ([#4983](https://github.com/andymai/gridfinity-layout-tool/issues/4983)) ([c1e1d95](https://github.com/andymai/gridfinity-layout-tool/commit/c1e1d95dac39817b010c6efa32856c48a9a35094))
* **share:** keep the share popover open when a click inside it changes the status ([#4977](https://github.com/andymai/gridfinity-layout-tool/issues/4977)) ([4331154](https://github.com/andymai/gridfinity-layout-tool/commit/4331154ef5d6690e450bc6ec83fcf256bc0d6c7e))
* **share:** match whole words in the content filter and name the blocked field ([#4964](https://github.com/andymai/gridfinity-layout-tool/issues/4964)) ([fafd7af](https://github.com/andymai/gridfinity-layout-tool/commit/fafd7af8b006a49d44dca079c9cb53f5559eb1ef))
* **share:** write a share update only over the blob it read ([#4967](https://github.com/andymai/gridfinity-layout-tool/issues/4967)) ([bd1d75e](https://github.com/andymai/gridfinity-layout-tool/commit/bd1d75e49d6b490fc5156a0ab2d26e28ef1af811)), closes [#4961](https://github.com/andymai/gridfinity-layout-tool/issues/4961)
* **storage:** retry a failed layout save and guard the tab while unsaved ([#4956](https://github.com/andymai/gridfinity-layout-tool/issues/4956)) ([8158db8](https://github.com/andymai/gridfinity-layout-tool/commit/8158db8f971929eb2ae2348812d6d2b9755ad47c))

## [4.539.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.538.0...gridfinity-layout-tool-v4.539.0) (2026-11-11)


### Features

* **bin-designer:** video tips for seven more features ([#4943](https://github.com/andymai/gridfinity-layout-tool/issues/4943)) ([29c070a](https://github.com/andymai/gridfinity-layout-tool/commit/29c070aec2fcea5a9ac9edf8c0f468e56d30febd))
* **docs:** capture light and dark screenshots and clips ([#4938](https://github.com/andymai/gridfinity-layout-tool/issues/4938)) ([8d915df](https://github.com/andymai/gridfinity-layout-tool/commit/8d915df3a51eb344e90fd4f0b383bd6dda9a8a3b))
* **docs:** serve the user docs at /docs ([#4939](https://github.com/andymai/gridfinity-layout-tool/issues/4939)) ([7cc0ab0](https://github.com/andymai/gridfinity-layout-tool/commit/7cc0ab08772f8012d5ba5a1cc72667cb11348980))


### Bug Fixes

* **generation:** forward the lid face groups from a combined export ([#4946](https://github.com/andymai/gridfinity-layout-tool/issues/4946)) ([56074d7](https://github.com/andymai/gridfinity-layout-tool/commit/56074d73ae2c625dc8a4eb9e5d32407cefa7889e))
* **header:** stop header controls overlapping below 1280px ([#4941](https://github.com/andymai/gridfinity-layout-tool/issues/4941)) ([201889e](https://github.com/andymai/gridfinity-layout-tool/commit/201889e2beb3e4f634817655b8e52f7ee356ddd1))

## [4.538.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.537.1...gridfinity-layout-tool-v4.538.0) (2026-11-11)


### Features

* **baseplate:** stack mixed eco tiles vertically ([#4912](https://github.com/andymai/gridfinity-layout-tool/issues/4912)) ([f3c3832](https://github.com/andymai/gridfinity-layout-tool/commit/f3c3832b39bf77d2119dc0246f69be138a32ce30))


### Bug Fixes

* **baseplate:** correct the mixed-size stack wording and translations ([#4931](https://github.com/andymai/gridfinity-layout-tool/issues/4931)) ([3d0d17c](https://github.com/andymai/gridfinity-layout-tool/commit/3d0d17ce091d68443496b312ebb3a46b09fad227))
* **bin-designer:** snap pathfinder rings before clipping ([#4930](https://github.com/andymai/gridfinity-layout-tool/issues/4930)) ([254e928](https://github.com/andymai/gridfinity-layout-tool/commit/254e9282f830ac4ba4776fbaa4eb688f737bef11))

## [4.537.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.537.0...gridfinity-layout-tool-v4.537.1) (2026-11-10)


### Bug Fixes

* **baseplate:** key every detached margin and pocket it on the grid ([#4925](https://github.com/andymai/gridfinity-layout-tool/issues/4925)) ([5cbf7b2](https://github.com/andymai/gridfinity-layout-tool/commit/5cbf7b2a15cac6b261362536ace9a7668d387fff))
* **bin-designer:** cut overhang feet at half-socket seams ([#4924](https://github.com/andymai/gridfinity-layout-tool/issues/4924)) ([1d9eadb](https://github.com/andymai/gridfinity-layout-tool/commit/1d9eadb0df8b979cb705025aa398cf2c6a5a04f5))
* **supporters:** pause and muffle the credits when a bin is clicked mid-roll ([#4923](https://github.com/andymai/gridfinity-layout-tool/issues/4923)) ([10a7304](https://github.com/andymai/gridfinity-layout-tool/commit/10a73044506b4d731d1809e15409f6d9264b72a1))

## [4.537.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.536.1...gridfinity-layout-tool-v4.537.0) (2026-11-09)


### Features

* **export:** cut removable dividers to fit the print bed in a split export ([#4909](https://github.com/andymai/gridfinity-layout-tool/issues/4909)) ([a215ff6](https://github.com/andymai/gridfinity-layout-tool/commit/a215ff6d0c33eb552514d0541807d4ac12f0298f))
* **i18n:** pick plural forms by count, per language ([#4888](https://github.com/andymai/gridfinity-layout-tool/issues/4888)) ([78ecd53](https://github.com/andymai/gridfinity-layout-tool/commit/78ecd53ef3df1f92bf55eb6634731613dac0ebc4))
* **i18n:** plural bin toasts, confirmations and link messages ([#4894](https://github.com/andymai/gridfinity-layout-tool/issues/4894)) ([26ac918](https://github.com/andymai/gridfinity-layout-tool/commit/26ac918287fb5033ed0bbb9f161efd871676a5d8))
* **i18n:** plural families for the count === 1 pairs ([#4896](https://github.com/andymai/gridfinity-layout-tool/issues/4896)) ([b4ba85a](https://github.com/andymai/gridfinity-layout-tool/commit/b4ba85a45fc3357101fa880b3c93022d8cc99df2))
* **i18n:** plural forms for the remaining (s) strings ([#4895](https://github.com/andymai/gridfinity-layout-tool/issues/4895)) ([32ab967](https://github.com/andymai/gridfinity-layout-tool/commit/32ab967cad883173017e67f25efc0afa2e441643))
* **i18n:** plural library and design counts ([#4893](https://github.com/andymai/gridfinity-layout-tool/issues/4893)) ([8f748bf](https://github.com/andymai/gridfinity-layout-tool/commit/8f748bf97ff33c14b71bfd84a29f0a6a7a96b123))


### Bug Fixes

* **analytics:** drop the link scanner's simulateEvent rejections ([#4907](https://github.com/andymai/gridfinity-layout-tool/issues/4907)) ([f19484f](https://github.com/andymai/gridfinity-layout-tool/commit/f19484f65a21e0c431d4e1fe82290c9ccd80d3b1))
* **baseplate:** give the empty Baseplate library its own New baseplate action ([#4892](https://github.com/andymai/gridfinity-layout-tool/issues/4892)) ([0585ead](https://github.com/andymai/gridfinity-layout-tool/commit/0585eada18abd7f5ec582244b5a8d30553fbe0d4))
* **bin-designer:** fit the preview toolbar to the preview, not the window ([#4883](https://github.com/andymai/gridfinity-layout-tool/issues/4883)) ([e2110d6](https://github.com/andymai/gridfinity-layout-tool/commit/e2110d681448caae525efc1b67464868b34f591f))
* **bin-designer:** show the bento tips after the grid choice, not beside it ([#4884](https://github.com/andymai/gridfinity-layout-tool/issues/4884)) ([86d1947](https://github.com/andymai/gridfinity-layout-tool/commit/86d1947aa40cba4e04eec407d8dbf04b105478e9))
* **bin-designer:** space the floor text row from the drainage holes row ([#4891](https://github.com/andymai/gridfinity-layout-tool/issues/4891)) ([e452fce](https://github.com/andymai/gridfinity-layout-tool/commit/e452fcea56c665f1ac691a8afcbcae08994070b7))
* **context-menu:** clamp again when the menu grows after opening ([#4898](https://github.com/andymai/gridfinity-layout-tool/issues/4898)) ([8d15dba](https://github.com/andymai/gridfinity-layout-tool/commit/8d15dba7e358c6f9d8a0acc5e7753324c7af52f0))
* **copy:** finish the sentence-case sweep ([#4889](https://github.com/andymai/gridfinity-layout-tool/issues/4889)) ([bd24fd5](https://github.com/andymai/gridfinity-layout-tool/commit/bd24fd545a7b589c6a0286b771082ffe41d266b9))
* **copy:** set the remaining Title Case labels in sentence case ([#4885](https://github.com/andymai/gridfinity-layout-tool/issues/4885)) ([faa705d](https://github.com/andymai/gridfinity-layout-tool/commit/faa705d5a41659033fea4022616b8280b4122d83))
* **design-system:** space an Input's text from its left icon ([#4886](https://github.com/andymai/gridfinity-layout-tool/issues/4886)) ([4033433](https://github.com/andymai/gridfinity-layout-tool/commit/40334331eb91516bb67244ee8a9aa4d5c05625fe))
* **designer:** one divided block per settings group ([#4903](https://github.com/andymai/gridfinity-layout-tool/issues/4903)) ([7acda26](https://github.com/andymai/gridfinity-layout-tool/commit/7acda26fcbdfc74c8b49307f6d92e1248b508ce3))
* **header:** reach Settings from the bin designer and baseplate below desktop ([#4879](https://github.com/andymai/gridfinity-layout-tool/issues/4879)) ([eb7f28e](https://github.com/andymai/gridfinity-layout-tool/commit/eb7f28eaccccd01706f30736a365188d8c98eac4))
* **help:** build the help dialog from the shared dialog parts ([#4900](https://github.com/andymai/gridfinity-layout-tool/issues/4900)) ([7533755](https://github.com/andymai/gridfinity-layout-tool/commit/7533755d5d73da48043983d6f49fd6f2fd22ec33))
* **help:** show undo and redo keys in uppercase ([#4899](https://github.com/andymai/gridfinity-layout-tool/issues/4899)) ([96a79a9](https://github.com/andymai/gridfinity-layout-tool/commit/96a79a970ca2fbdaa2745380c5b4b05468322229))
* **i18n:** explain what half-grid mode changes ([#4908](https://github.com/andymai/gridfinity-layout-tool/issues/4908)) ([43cd7df](https://github.com/andymai/gridfinity-layout-tool/commit/43cd7dfde833235d5b1aa7bdf04e24cd9fbb3d71))
* **i18n:** sentence case for the 3D model export heading ([#4901](https://github.com/andymai/gridfinity-layout-tool/issues/4901)) ([3f31b58](https://github.com/andymai/gridfinity-layout-tool/commit/3f31b588b8a288d7106f7409c6eccf57b271268a))
* **i18n:** translate labels built from English templates ([#4905](https://github.com/andymai/gridfinity-layout-tool/issues/4905)) ([b624ff1](https://github.com/andymai/gridfinity-layout-tool/commit/b624ff109512aa6116abd35eeed98d98f3f75270))
* **ui:** inline key hints use the Kbd chip ([#4902](https://github.com/andymai/gridfinity-layout-tool/issues/4902)) ([3bfb4f4](https://github.com/andymai/gridfinity-layout-tool/commit/3bfb4f4a8d030fbad5271877c5a18aa5d12523f2))
* **ui:** lead linked size inputs with their link toggle so fields align ([#4906](https://github.com/andymai/gridfinity-layout-tool/issues/4906)) ([777bea8](https://github.com/andymai/gridfinity-layout-tool/commit/777bea8d15aaa51b81a7b837985391caacabe14f))
* **ui:** lead the cutout inspector with the selected shape ([#4910](https://github.com/andymai/gridfinity-layout-tool/issues/4910)) ([a337c44](https://github.com/andymai/gridfinity-layout-tool/commit/a337c4420525b5e38c6727956154dd11c671a637))
* **ui:** one keycap style for shortcut lists ([#4904](https://github.com/andymai/gridfinity-layout-tool/issues/4904)) ([4a29c86](https://github.com/andymai/gridfinity-layout-tool/commit/4a29c86c062000fba32c4b33eba346a960668e4a))
* **ui:** set hand-built dialog titles at the dialog title size ([#4887](https://github.com/andymai/gridfinity-layout-tool/issues/4887)) ([e7a0cbd](https://github.com/andymai/gridfinity-layout-tool/commit/e7a0cbd4a1272216c69199813cb3a3a21b100290))

## [4.536.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.536.0...gridfinity-layout-tool-v4.536.1) (2026-11-08)


### Bug Fixes

* **baseplate:** finish moving the baseplate panel onto the sidebar idioms ([#4869](https://github.com/andymai/gridfinity-layout-tool/issues/4869)) ([391f62d](https://github.com/andymai/gridfinity-layout-tool/commit/391f62d48e780edde99ac08703f840bdb2e52d31))
* **baseplate:** give the Base section the sidebar's switches and info dots ([#4868](https://github.com/andymai/gridfinity-layout-tool/issues/4868)) ([01de461](https://github.com/andymai/gridfinity-layout-tool/commit/01de4619f5c91fbd6aa44f875832cdb446174881))
* **baseplate:** move the eco plate explanation behind an info dot ([#4867](https://github.com/andymai/gridfinity-layout-tool/issues/4867)) ([8301c92](https://github.com/andymai/gridfinity-layout-tool/commit/8301c9233cdcf6105303f663727ed48b9fd58a55))
* **bin-designer:** bring the workspaces onto the sidebar's switches and info dots ([#4870](https://github.com/andymai/gridfinity-layout-tool/issues/4870)) ([ba1d9d5](https://github.com/andymai/gridfinity-layout-tool/commit/ba1d9d5a09dbf9333b9681952c2d5cfd969b7c49))
* **bin-inspector:** shorten the inspector's notices ([#4873](https://github.com/andymai/gridfinity-layout-tool/issues/4873)) ([c8621c5](https://github.com/andymai/gridfinity-layout-tool/commit/c8621c56aa4faf21eddcb02d68b3ae910b5b61ae))
* **export:** drop zero-area triangles that slicers read as non-manifold edges ([#4872](https://github.com/andymai/gridfinity-layout-tool/issues/4872)) ([49c8a21](https://github.com/andymai/gridfinity-layout-tool/commit/49c8a2188fc15493e55c475f65700e8add92ecc9))
* **ui:** show a settings row's explanation behind an info dot ([#4871](https://github.com/andymai/gridfinity-layout-tool/issues/4871)) ([dbec1bb](https://github.com/andymai/gridfinity-layout-tool/commit/dbec1bb14f0de368fe7545521676894bb01e3068))

## [4.536.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.535.1...gridfinity-layout-tool-v4.536.0) (2026-11-08)


### Features

* **bin-designer:** choose a color's surface without ticking a box first ([#4864](https://github.com/andymai/gridfinity-layout-tool/issues/4864)) ([4e0a48d](https://github.com/andymai/gridfinity-layout-tool/commit/4e0a48d88bfe4c8cba93f9e6ed7a1f8657eda31e))

## [4.535.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.535.0...gridfinity-layout-tool-v4.535.1) (2026-11-08)


### Bug Fixes

* **bin-designer:** keep text out of accent bands ([#4862](https://github.com/andymai/gridfinity-layout-tool/issues/4862)) ([fb1d34d](https://github.com/andymai/gridfinity-layout-tool/commit/fb1d34dc230421b15ff51aa2456f4121e344d008))

## [4.535.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.534.0...gridfinity-layout-tool-v4.535.0) (2026-11-07)


### Features

* **bin-designer:** take multi-color bins and Bento out of experimental ([#4857](https://github.com/andymai/gridfinity-layout-tool/issues/4857)) ([f522134](https://github.com/andymai/gridfinity-layout-tool/commit/f5221342333c9e1f39ffb7b7f12fba0dc29e5d95))
* **settings:** move SpaceMouse from Labs to Settings ([#4854](https://github.com/andymai/gridfinity-layout-tool/issues/4854)) ([599b850](https://github.com/andymai/gridfinity-layout-tool/commit/599b850a735b143141f4d5111cae05ced908a1e1))
* **whats-new:** announce Workshop, slanted bins and Find bins that fit leaving Labs ([#4856](https://github.com/andymai/gridfinity-layout-tool/issues/4856)) ([286bec5](https://github.com/andymai/gridfinity-layout-tool/commit/286bec5c39136272f36c96441c1ab15debe72ab8))


### Bug Fixes

* **generation:** keep text on label plate and fit test exports ([#4858](https://github.com/andymai/gridfinity-layout-tool/issues/4858)) ([743a436](https://github.com/andymai/gridfinity-layout-tool/commit/743a436d28401b623fdcda77f08d4221fe7d2527))
* **generation:** load a design's fonts before exporting it ([#4848](https://github.com/andymai/gridfinity-layout-tool/issues/4848)) ([c9ba501](https://github.com/andymai/gridfinity-layout-tool/commit/c9ba5017b06b8a88ce51b3fe6325ecab688ac459)), closes [#4847](https://github.com/andymai/gridfinity-layout-tool/issues/4847)

## [4.534.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.533.0...gridfinity-layout-tool-v4.534.0) (2026-11-06)


### Features

* **bin-designer:** graduate slanted bins out of Labs, marked experimental ([#4853](https://github.com/andymai/gridfinity-layout-tool/issues/4853)) ([bb14ba8](https://github.com/andymai/gridfinity-layout-tool/commit/bb14ba85f9c860da8d7f60d24b522d0a7829d1c1))
* **bin-designer:** graduate Workshop out of Labs ([#4851](https://github.com/andymai/gridfinity-layout-tool/issues/4851)) ([1bffa99](https://github.com/andymai/gridfinity-layout-tool/commit/1bffa9981f646de2596ecb006ef93f9a8ea20f67))
* **community:** graduate the showcase and designer search out of Labs ([#4850](https://github.com/andymai/gridfinity-layout-tool/issues/4850)) ([4f6b9e3](https://github.com/andymai/gridfinity-layout-tool/commit/4f6b9e3e3bffa340f9341033b8f52d6c6ccfe0a1))
* **layout:** graduate Find Bins That Fit and drop its right-drag shortcut ([#4852](https://github.com/andymai/gridfinity-layout-tool/issues/4852)) ([0a0dc32](https://github.com/andymai/gridfinity-layout-tool/commit/0a0dc32cc48b95b6eb167cf56b9b4a1f204ce67a))

## [4.533.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.532.0...gridfinity-layout-tool-v4.533.0) (2026-11-05)


### Features

* **bin-designer:** drop or paste a photo onto the cut editor to trace it ([#4836](https://github.com/andymai/gridfinity-layout-tool/issues/4836)) ([10e452f](https://github.com/andymai/gridfinity-layout-tool/commit/10e452f88d9c490f1aebaaadeacce2c81bc2c07d))
* **bin-designer:** list a bin's pockets on phones and tablets ([#4839](https://github.com/andymai/gridfinity-layout-tool/issues/4839)) ([fd5815e](https://github.com/andymai/gridfinity-layout-tool/commit/fd5815ee03016b65face864d4bd3a7e7978c33ad))
* **bin-designer:** offer Scan a tool from the panel, editor header and search ([#4834](https://github.com/andymai/gridfinity-layout-tool/issues/4834)) ([5675148](https://github.com/andymai/gridfinity-layout-tool/commit/5675148b2556c9f5e117dba287317d912a33621f))
* **bin-designer:** open scanning on a choice of phone or this computer ([#4833](https://github.com/andymai/gridfinity-layout-tool/issues/4833)) ([8442aba](https://github.com/andymai/gridfinity-layout-tool/commit/8442aba2a7a0fc6e0150fec3e0cf775cee8e60a6))
* **bin-designer:** scan a tool from the command palette and What's New ([#4835](https://github.com/andymai/gridfinity-layout-tool/issues/4835)) ([5c4d1dd](https://github.com/andymai/gridfinity-layout-tool/commit/5c4d1ddd310186ff7ea812b4ea7d020d73adf9eb))
* **bin-designer:** scan a tool on phones and tablets ([#4838](https://github.com/andymai/gridfinity-layout-tool/issues/4838)) ([c051411](https://github.com/andymai/gridfinity-layout-tool/commit/c051411742257dcc945c0aee6b7a45275d4e2cfe))
* **bin-designer:** set the panel's groups apart from their sub-headers ([#4822](https://github.com/andymai/gridfinity-layout-tool/issues/4822)) ([c4ec573](https://github.com/andymai/gridfinity-layout-tool/commit/c4ec573dd09359b3cebc513de66626167828c982))
* **layout:** turn a placed bin through all four directions ([#4843](https://github.com/andymai/gridfinity-layout-tool/issues/4843)) ([2bf37ad](https://github.com/andymai/gridfinity-layout-tool/commit/2bf37adb3caa63a4e64e3cea452842eebb036550))


### Bug Fixes

* **bin-designer:** make I and J open the SVG and STL imports ([#4831](https://github.com/andymai/gridfinity-layout-tool/issues/4831)) ([d2f98e1](https://github.com/andymai/gridfinity-layout-tool/commit/d2f98e114cafb8d965a2dc1240960ce8c18d3784))
* **bin-designer:** print a bin whole when it fits the bed diagonally ([#4840](https://github.com/andymai/gridfinity-layout-tool/issues/4840)) ([2b2e00a](https://github.com/andymai/gridfinity-layout-tool/commit/2b2e00a1cefd169b383658bbd4f027023b269c0b))
* **bin-designer:** say why a repeat's rows or columns won't grow ([#4841](https://github.com/andymai/gridfinity-layout-tool/issues/4841)) ([a9d9640](https://github.com/andymai/gridfinity-layout-tool/commit/a9d9640dc7fa10d5d2d51a569682285e6ec35d2b))
* **bin-designer:** show the scan entry when the cut editor opens ([#4830](https://github.com/andymai/gridfinity-layout-tool/issues/4830)) ([1232e6d](https://github.com/andymai/gridfinity-layout-tool/commit/1232e6d161da1cfc856e66254f8f60546d43fbb0))
* **bin-designer:** stop an interior fillet standing proud of a label tab ([#4842](https://github.com/andymai/gridfinity-layout-tool/issues/4842)) ([fa2648c](https://github.com/andymai/gridfinity-layout-tool/commit/fa2648c5b796923b399c31e02ed0bbf827aedc64))

## [4.532.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.531.0...gridfinity-layout-tool-v4.532.0) (2026-11-04)


### Features

* **bin-designer:** clean up a traced outline ([#4815](https://github.com/andymai/gridfinity-layout-tool/issues/4815)) ([343d469](https://github.com/andymai/gridfinity-layout-tool/commit/343d469829f36a57ee9355667383a10aaf373e8e))
* **bin-designer:** edit an island's points, with a magnifier ([#4819](https://github.com/andymai/gridfinity-layout-tool/issues/4819)) ([f476172](https://github.com/andymai/gridfinity-layout-tool/commit/f4761726598f098f318e67abdb25f3990e6975dc))
* **scan:** measure a tall tool at its own height with a strip on top ([#4825](https://github.com/andymai/gridfinity-layout-tool/issues/4825)) ([49277fd](https://github.com/andymai/gridfinity-layout-tool/commit/49277fdff2937f2fa372f0c596c0d6ee9a9bdff4))
* **scan:** save traced tools as SVG, DXF or STL ([#4824](https://github.com/andymai/gridfinity-layout-tool/issues/4824)) ([6054eb0](https://github.com/andymai/gridfinity-layout-tool/commit/6054eb0e8f412513e9aa1de880d65fd02e21edb9))


### Bug Fixes

* **bin-designer:** keep a hinged lid's snap when the lip is dipped ([#4821](https://github.com/andymai/gridfinity-layout-tool/issues/4821)) ([603e4b8](https://github.com/andymai/gridfinity-layout-tool/commit/603e4b8d92889e0b0da57acab3dd9a3448f9483c))
* **bin-designer:** round a funnel cutout's top shoulder onto its slope ([#4820](https://github.com/andymai/gridfinity-layout-tool/issues/4820)) ([8d460d3](https://github.com/andymai/gridfinity-layout-tool/commit/8d460d30aa46eb2b021ce49e9d8945a27fcf5c31))
* **scan:** keep traced outlines from crossing themselves ([#4823](https://github.com/andymai/gridfinity-layout-tool/issues/4823)) ([8720879](https://github.com/andymai/gridfinity-layout-tool/commit/872087946e43cbf86a8fe33a2c8f1e37bced6886))

## [4.531.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.530.0...gridfinity-layout-tool-v4.531.0) (2026-11-03)


### Features

* **bin-designer:** drill magnet and screw holes at the corners only ([#4813](https://github.com/andymai/gridfinity-layout-tool/issues/4813)) ([97ddd31](https://github.com/andymai/gridfinity-layout-tool/commit/97ddd31b58881cf6f1058e172010c0f30d041a10))

## [4.530.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.529.0...gridfinity-layout-tool-v4.530.0) (2026-11-03)


### Features

* **bin-designer:** cut one pocket to two depths along a line ([#4797](https://github.com/andymai/gridfinity-layout-tool/issues/4797)) ([e1be471](https://github.com/andymai/gridfinity-layout-tool/commit/e1be4710c7976731775dbbc7ca414490a3cbf514))
* **bin-designer:** export a shadow board as SVG or DXF ([#4804](https://github.com/andymai/gridfinity-layout-tool/issues/4804)) ([b3b381b](https://github.com/andymai/gridfinity-layout-tool/commit/b3b381b11b2890b9e3128d85f78668170b69dbb4))
* **bin-designer:** keep islands standing inside path cutouts ([#4810](https://github.com/andymai/gridfinity-layout-tool/issues/4810)) ([eadde31](https://github.com/andymai/gridfinity-layout-tool/commit/eadde31b5e16a23fbe266f83bd05fad5e7ad39a7))
* **bin-designer:** trace a photo of tools on the computer ([#4812](https://github.com/andymai/gridfinity-layout-tool/issues/4812)) ([348a480](https://github.com/andymai/gridfinity-layout-tool/commit/348a480e42d3fcd1ca606f4894acf86d91ddcb65))
* **bin-designer:** turn shapes to fit when auto-arranging ([#4799](https://github.com/andymai/gridfinity-layout-tool/issues/4799)) ([b4acf54](https://github.com/andymai/gridfinity-layout-tool/commit/b4acf54c812d2ef80676c5c4d2935eb97a01db18))
* **bin-designer:** warn about pockets that will print too thin ([#4795](https://github.com/andymai/gridfinity-layout-tool/issues/4795)) ([e3d839e](https://github.com/andymai/gridfinity-layout-tool/commit/e3d839efcfaa84f3b56d1f461b6d570675fbd8c3))
* **scan:** keep the holes in a scanned tool ([#4811](https://github.com/andymai/gridfinity-layout-tool/issues/4811)) ([24302bc](https://github.com/andymai/gridfinity-layout-tool/commit/24302bc30641f916f070112b771f76841260081d))
* **scan:** trace every tool in one photo ([#4806](https://github.com/andymai/gridfinity-layout-tool/issues/4806)) ([fed927c](https://github.com/andymai/gridfinity-layout-tool/commit/fed927c1c375652a2ecad7352f61cbfd66c9b3a5))


### Bug Fixes

* **bin-designer:** keep settings across body type switches and explain height units ([#4798](https://github.com/andymai/gridfinity-layout-tool/issues/4798)) ([ca93702](https://github.com/andymai/gridfinity-layout-tool/commit/ca9370271fa4571fae8ab55555bd36c503f46cca))
* **bin-designer:** show the height control on scoop wall cutouts ([#4805](https://github.com/andymai/gridfinity-layout-tool/issues/4805)) ([bc6d512](https://github.com/andymai/gridfinity-layout-tool/commit/bc6d512f4080de99ad2beeab495dcb619c206116))

## [4.529.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.528.0...gridfinity-layout-tool-v4.529.0) (2026-11-02)


### Features

* **bin-designer:** add a round entry edge as an alternative to the chamfer ([#4792](https://github.com/andymai/gridfinity-layout-tool/issues/4792)) ([8a8c555](https://github.com/andymai/gridfinity-layout-tool/commit/8a8c5552fcb39a2b740a1217edf3ace88b39a224))
* **bin-designer:** add finger access cuts beside pockets ([#4793](https://github.com/andymai/gridfinity-layout-tool/issues/4793)) ([8098957](https://github.com/andymai/gridfinity-layout-tool/commit/8098957eca235b06adf6fb0a763f425de86d7aff))
* **bin-designer:** add lip notches so smaller stacked bins stay on the grid ([#4790](https://github.com/andymai/gridfinity-layout-tool/issues/4790)) ([0b82669](https://github.com/andymai/gridfinity-layout-tool/commit/0b82669265d633c7b8889940c0c9882c3c2f783c))
* **bin-designer:** add pocket depth modes and ask tool thickness on import ([#4791](https://github.com/andymai/gridfinity-layout-tool/issues/4791)) ([59fc0a4](https://github.com/andymai/gridfinity-layout-tool/commit/59fc0a4bf79a87eddd393c802845f7e3ef1b468c))
* **export:** send exports to a folder or a URL ([#4784](https://github.com/andymai/gridfinity-layout-tool/issues/4784)) ([cf1941a](https://github.com/andymai/gridfinity-layout-tool/commit/cf1941a3efee2fd581f45b6e650b2701197b1aeb))


### Bug Fixes

* **analytics:** ignore Safari extension storage-quota errors ([#4789](https://github.com/andymai/gridfinity-layout-tool/issues/4789)) ([ac782c9](https://github.com/andymai/gridfinity-layout-tool/commit/ac782c90b7e6d6c2c5e6d61ca2e2569e8787c2ab))

## [4.528.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.527.0...gridfinity-layout-tool-v4.528.0) (2026-11-02)


### Features

* **bin-designer:** add video tips for nine more features ([#4781](https://github.com/andymai/gridfinity-layout-tool/issues/4781)) ([4fcb283](https://github.com/andymai/gridfinity-layout-tool/commit/4fcb283a833f700c61cf0e6b0129c1277cbf3dd7))
* **bin-designer:** add video tips for scoops, lids and the Cut Editor ([#4771](https://github.com/andymai/gridfinity-layout-tool/issues/4771)) ([1d715d9](https://github.com/andymai/gridfinity-layout-tool/commit/1d715d909c9dba937ab58e8c78f308b782f127e7))
* **bin-designer:** put a pull tab on the center divider ([#4780](https://github.com/andymai/gridfinity-layout-tool/issues/4780)) ([c04e7be](https://github.com/andymai/gridfinity-layout-tool/commit/c04e7beec59754f379f156b60439ac538f05c3a8))
* **bin-designer:** put pull tabs on any of the four walls ([#4778](https://github.com/andymai/gridfinity-layout-tool/issues/4778)) ([306473d](https://github.com/andymai/gridfinity-layout-tool/commit/306473d7dd61cfa0b141a5cf6d539b5a53f50f66))


### Bug Fixes

* **analytics:** ignore a wallet extension's window.ethereum error ([#4773](https://github.com/andymai/gridfinity-layout-tool/issues/4773)) ([2b4ec02](https://github.com/andymai/gridfinity-layout-tool/commit/2b4ec021f91668cb9b804548f6e70ccee791eda6))
* **baseplate:** keep magnet crush ribs on split plates and after reload ([#4774](https://github.com/andymai/gridfinity-layout-tool/issues/4774)) ([d6e8c35](https://github.com/andymai/gridfinity-layout-tool/commit/d6e8c358d8bf859977243d31de8d1d77a780aa07))
* **baseplate:** stack custom-shaped plates in the same orientation ([#4779](https://github.com/andymai/gridfinity-layout-tool/issues/4779)) ([12bea0b](https://github.com/andymai/gridfinity-layout-tool/commit/12bea0baa039525051dfcaa87004fda6993706e9))
* follow-ups from reviewing video tips, pull tabs and stacked baseplates ([#4782](https://github.com/andymai/gridfinity-layout-tool/issues/4782)) ([f91b5c2](https://github.com/andymai/gridfinity-layout-tool/commit/f91b5c2519636c8a9f0d19602c3647e93ecc5439))
* **generation:** build crush-rib magnet holes in the fast draft preview ([#4776](https://github.com/andymai/gridfinity-layout-tool/issues/4776)) ([3f44b5d](https://github.com/andymai/gridfinity-layout-tool/commit/3f44b5d710a25a46e44ea08fa394d60480dac64e))

## [4.527.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.526.2...gridfinity-layout-tool-v4.527.0) (2026-11-01)


### Features

* **baseplate:** add screw-hole edge inset and inner cell corner ([#4765](https://github.com/andymai/gridfinity-layout-tool/issues/4765)) ([105b244](https://github.com/andymai/gridfinity-layout-tool/commit/105b244d9ea259fc2ac6828019ecb02c0a7c261e))

## [4.526.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.526.1...gridfinity-layout-tool-v4.526.2) (2026-10-31)


### Bug Fixes

* **bin-designer:** center a scanned outline in the bin ([#4767](https://github.com/andymai/gridfinity-layout-tool/issues/4767)) ([eec2788](https://github.com/andymai/gridfinity-layout-tool/commit/eec2788e4c688955d13bd4c34f4e5cbbfc65cc35))
* **i18n:** fill version, variant and branch placeholders ([#4766](https://github.com/andymai/gridfinity-layout-tool/issues/4766)) ([195ae9f](https://github.com/andymai/gridfinity-layout-tool/commit/195ae9fe8d1507d0ee96f710b21e9d38420bdf85))

## [4.526.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.526.0...gridfinity-layout-tool-v4.526.1) (2026-10-31)


### Bug Fixes

* **deps:** move minimatch to 11.x and glob to 14.x past new advisories ([#4762](https://github.com/andymai/gridfinity-layout-tool/issues/4762)) ([2ee33ed](https://github.com/andymai/gridfinity-layout-tool/commit/2ee33ed301c03ff03dcb9a959693bb2b9a94d425))

## [4.526.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.525.1...gridfinity-layout-tool-v4.526.0) (2026-10-31)


### Features

* **baseplate:** add Eco Plate mode ([#4741](https://github.com/andymai/gridfinity-layout-tool/issues/4741)) ([a96b7e1](https://github.com/andymai/gridfinity-layout-tool/commit/a96b7e1bdb8b363abd04e35b51935dad5496bdc3))
* **baseplate:** announce Eco plate and say what it saves ([#4760](https://github.com/andymai/gridfinity-layout-tool/issues/4760)) ([f6da44f](https://github.com/andymai/gridfinity-layout-tool/commit/f6da44fbc85dcfa3610301a044047d51055823c4))
* **baseplate:** relieve padded eco plate edges, clear of screws and magnets ([#4758](https://github.com/andymai/gridfinity-layout-tool/issues/4758)) ([020fb5f](https://github.com/andymai/gridfinity-layout-tool/commit/020fb5f98ebac92cabcf150f9d2b3fc47234cfd3))


### Performance

* **baseplate:** draft eco plates on Manifold and defer large ones again ([#4759](https://github.com/andymai/gridfinity-layout-tool/issues/4759)) ([7c3493d](https://github.com/andymai/gridfinity-layout-tool/commit/7c3493d7f990aa16edaacbff079340a88ff5989b))

## [4.525.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.525.0...gridfinity-layout-tool-v4.525.1) (2026-10-30)


### Bug Fixes

* **deps:** bump pnpm to 11.28.8, clearing 17 pnpm advisories ([#4748](https://github.com/andymai/gridfinity-layout-tool/issues/4748)) ([192578d](https://github.com/andymai/gridfinity-layout-tool/commit/192578daec4e49d13e2303c4caa883b6e873a20b))
* **deps:** floor ct-core's vite at 6.4.5 for GHSA-8g5g-mxqh-grgj ([#4746](https://github.com/andymai/gridfinity-layout-tool/issues/4746)) ([ed9a53f](https://github.com/andymai/gridfinity-layout-tool/commit/ed9a53fb732ebcf7637f37453e4db14106834ae6))

## [4.525.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.524.1...gridfinity-layout-tool-v4.525.0) (2026-10-29)


### Features

* **supporters:** backfill missing messages and join dates from a Ko-fi export ([#4736](https://github.com/andymai/gridfinity-layout-tool/issues/4736)) ([ac384d7](https://github.com/andymai/gridfinity-layout-tool/commit/ac384d7a41d213d5c84cccfc757ab88deef0e84c))
* **supporters:** tidy the credits roll and give Somebody a department ([#4737](https://github.com/andymai/gridfinity-layout-tool/issues/4737)) ([23d0eac](https://github.com/andymai/gridfinity-layout-tool/commit/23d0eac983554c8fa18599271970bb9ef9b6e880))


### Bug Fixes

* **supporters:** merge a repeat Ko-fi tip into the supporter's record ([#4735](https://github.com/andymai/gridfinity-layout-tool/issues/4735)) ([6a6fcd6](https://github.com/andymai/gridfinity-layout-tool/commit/6a6fcd6bdd35289fcdaa4030dcfa0faa711df585))
* **supporters:** return the camera after a found supporter is let go ([#4738](https://github.com/andymai/gridfinity-layout-tool/issues/4738)) ([c6d77f7](https://github.com/andymai/gridfinity-layout-tool/commit/c6d77f7b3f26eea80ad8eb9361706c67eb94db77))

## [4.524.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.524.0...gridfinity-layout-tool-v4.524.1) (2026-10-29)


### Bug Fixes

* **deploy:** install a fresh node_modules on Vercel so new patches apply ([#4733](https://github.com/andymai/gridfinity-layout-tool/issues/4733)) ([6294fea](https://github.com/andymai/gridfinity-layout-tool/commit/6294fea66946ec4dd7162bf0e337f91223ae4008))

## [4.524.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.523.3...gridfinity-layout-tool-v4.524.0) (2026-10-29)


### Features

* **supporters:** add achievements, pokes, a post-credits scene and credit links ([#4729](https://github.com/andymai/gridfinity-layout-tool/issues/4729)) ([7a6be7d](https://github.com/andymai/gridfinity-layout-tool/commit/7a6be7dcf4dd1e05ef70130a91f0a26e17c31c5b))
* **supporters:** add an opt-in chiptune soundtrack to the credits ([#4730](https://github.com/andymai/gridfinity-layout-tool/issues/4730)) ([f34f4ff](https://github.com/andymai/gridfinity-layout-tool/commit/f34f4ff350ddaefbd3aae5d8b0900caef0c3b290))
* **supporters:** assign each supporter a stable credits department ([#4727](https://github.com/andymai/gridfinity-layout-tool/issues/4727)) ([a94f270](https://github.com/andymai/gridfinity-layout-tool/commit/a94f2708616e36f2ccacdf4bd3fbc3e0bd7c0e8c))
* **supporters:** keep supporter messages whole up to 280 characters ([#4731](https://github.com/andymai/gridfinity-layout-tool/issues/4731)) ([896805f](https://github.com/andymai/gridfinity-layout-tool/commit/896805fe4aa04c8d25e68d108de5863055a19261))
* **supporters:** turn the supporters page into game end credits ([#4728](https://github.com/andymai/gridfinity-layout-tool/issues/4728)) ([3afeacf](https://github.com/andymai/gridfinity-layout-tool/commit/3afeacfaab07db60331ee5c0920f78b161f9e227))

## [4.523.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.523.2...gridfinity-layout-tool-v4.523.3) (2026-10-29)


### Bug Fixes

* **baseplate:** flatten stacked plate ridges so the seam prints with Classic walls ([#4724](https://github.com/andymai/gridfinity-layout-tool/issues/4724)) ([36592b9](https://github.com/andymai/gridfinity-layout-tool/commit/36592b9645e66ea905201c65b87eb93d4e06b8c4))
* **deps:** remove deepmerge from the tree to clear its prototype-poisoning advisory ([#4725](https://github.com/andymai/gridfinity-layout-tool/issues/4725)) ([3499b5a](https://github.com/andymai/gridfinity-layout-tool/commit/3499b5a509f1dac7381fd520ca910eca78d2f21c))

## [4.523.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.523.1...gridfinity-layout-tool-v4.523.2) (2026-10-26)


### Bug Fixes

* **bin-designer:** show the lid slider exactly when a lid is built ([#4706](https://github.com/andymai/gridfinity-layout-tool/issues/4706)) ([bdba2c5](https://github.com/andymai/gridfinity-layout-tool/commit/bdba2c5c4dee9404f31706b96867fdc1d443620f))
* **deps:** raise override floors past new undici, zod, fast-uri and serialize-javascript advisories ([#4701](https://github.com/andymai/gridfinity-layout-tool/issues/4701)) ([5acd493](https://github.com/andymai/gridfinity-layout-tool/commit/5acd4938ae7cdd5d48604a95a355eef68f5b9973))
* **design-linking:** ship lid, dividers and feet with a quick export ([#4705](https://github.com/andymai/gridfinity-layout-tool/issues/4705)) ([4cbfde0](https://github.com/andymai/gridfinity-layout-tool/commit/4cbfde03a75be6634c91e24849b1823c3aa00df1))
* **split:** leave a 0.1mm gap at each seam so split bins assemble under size ([#4704](https://github.com/andymai/gridfinity-layout-tool/issues/4704)) ([1743d90](https://github.com/andymai/gridfinity-layout-tool/commit/1743d904295f54c52c95d6d919d4065f2ba57e44))

## [4.523.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.523.0...gridfinity-layout-tool-v4.523.1) (2026-10-25)


### Bug Fixes

* **layout-export:** keep multi-color body-only bins colored in the 3MF project ([#4697](https://github.com/andymai/gridfinity-layout-tool/issues/4697)) ([20f14e1](https://github.com/andymai/gridfinity-layout-tool/commit/20f14e1488bc112db7e05492de77bcf6445a8c64))

## [4.523.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.522.0...gridfinity-layout-tool-v4.523.0) (2026-10-23)


### Features

* **bin-designer:** add floor text to hollow bins ([#4688](https://github.com/andymai/gridfinity-layout-tool/issues/4688)) ([c2b4dcb](https://github.com/andymai/gridfinity-layout-tool/commit/c2b4dcb8e09ee418cfe18b4dcbe0c091edbcdc04))


### Bug Fixes

* **feet:** stop detachable-foot pins 1mm short of their holes ([#4692](https://github.com/andymai/gridfinity-layout-tool/issues/4692)) ([058280d](https://github.com/andymai/gridfinity-layout-tool/commit/058280dff5d190e9b53476569fd1c1688359d848))
* **generation:** keep drainage holes clear of a leaning divider's root ([#4693](https://github.com/andymai/gridfinity-layout-tool/issues/4693)) ([51c5fcb](https://github.com/andymai/gridfinity-layout-tool/commit/51c5fcbcea27ec13689ac7316437f211a2a57c61))

## [4.522.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.521.1...gridfinity-layout-tool-v4.522.0) (2026-10-23)


### Features

* **designer:** switch between a layout's bins from the designer header ([#4685](https://github.com/andymai/gridfinity-layout-tool/issues/4685)) ([7752f4a](https://github.com/andymai/gridfinity-layout-tool/commit/7752f4ab4c7d8e90ffba2144ad94c5a52dca8024))


### Bug Fixes

* **designer:** save pending edits when switching designs ([#4684](https://github.com/andymai/gridfinity-layout-tool/issues/4684)) ([4e5515d](https://github.com/andymai/gridfinity-layout-tool/commit/4e5515df3615edc3cdf8eff516a0033127fcae0c))

## [4.521.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.521.0...gridfinity-layout-tool-v4.521.1) (2026-10-23)


### Bug Fixes

* **generation:** treat Safari's canceled kernel import as a stale asset ([#4683](https://github.com/andymai/gridfinity-layout-tool/issues/4683)) ([6d81b75](https://github.com/andymai/gridfinity-layout-tool/commit/6d81b757e7d62f1dccd8aef20a1896ba922da0c4))

## [4.521.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.520.1...gridfinity-layout-tool-v4.521.0) (2026-10-22)


### Features

* **layout:** print layout labels on linked blank-caption bins ([#4677](https://github.com/andymai/gridfinity-layout-tool/issues/4677)) ([2dfd22e](https://github.com/andymai/gridfinity-layout-tool/commit/2dfd22e6dd811f68b2d4082334a75ad03eb8d949))

## [4.520.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.520.0...gridfinity-layout-tool-v4.520.1) (2026-10-21)


### Bug Fixes

* **feet:** let detachable feet seat flush ([#4675](https://github.com/andymai/gridfinity-layout-tool/issues/4675)) ([ff483c5](https://github.com/andymai/gridfinity-layout-tool/commit/ff483c5f8dfb9e8d2f7e17379fa7c67b210e6dcc))

## [4.520.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.519.5...gridfinity-layout-tool-v4.520.0) (2026-10-21)


### Features

* **baseplate:** screw plates down where four pockets meet, with no added height ([#4670](https://github.com/andymai/gridfinity-layout-tool/issues/4670)) ([2de4f91](https://github.com/andymai/gridfinity-layout-tool/commit/2de4f91700c307140bf67ee2b472f3e9fbd2c935))

## [4.519.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.519.4...gridfinity-layout-tool-v4.519.5) (2026-10-21)


### Bug Fixes

* **split:** export a custom-shaped bin when a planned piece holds none of its shape ([#4668](https://github.com/andymai/gridfinity-layout-tool/issues/4668)) ([18c12b5](https://github.com/andymai/gridfinity-layout-tool/commit/18c12b51db54d756b484a85b5e68a17c55b14f39))

## [4.519.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.519.3...gridfinity-layout-tool-v4.519.4) (2026-10-20)


### Bug Fixes

* **bin-designer:** start new bins on full feet when half-grid mode is on ([#4665](https://github.com/andymai/gridfinity-layout-tool/issues/4665)) ([d228ff2](https://github.com/andymai/gridfinity-layout-tool/commit/d228ff22f9f903c832375e7cc27fee056b2efe6d))
* **cloud-share:** open older shared layouts whose bins have no notes or label ([#4666](https://github.com/andymai/gridfinity-layout-tool/issues/4666)) ([d3b1a02](https://github.com/andymai/gridfinity-layout-tool/commit/d3b1a024a133976c56c664f4aee7f73aaacb6fa1))
* **lid:** print a hinged lid's pin holes peak-up so the pin slides in ([#4667](https://github.com/andymai/gridfinity-layout-tool/issues/4667)) ([7ded7ad](https://github.com/andymai/gridfinity-layout-tool/commit/7ded7ad816bc115f9466c180647cefb2a52d8629))

## [4.519.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.519.2...gridfinity-layout-tool-v4.519.3) (2026-10-20)


### Bug Fixes

* **layout:** resize a design's placements in an order where each fits, and report any that don't ([#4658](https://github.com/andymai/gridfinity-layout-tool/issues/4658)) ([baa4638](https://github.com/andymai/gridfinity-layout-tool/commit/baa46381a6a4f6a4286319d80d061b7403792667))

## [4.519.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.519.1...gridfinity-layout-tool-v4.519.2) (2026-10-20)


### Bug Fixes

* **layout:** check linked resizes where the cascade puts each placement, and keep thumbnail writes current ([#4655](https://github.com/andymai/gridfinity-layout-tool/issues/4655)) ([5120109](https://github.com/andymai/gridfinity-layout-tool/commit/5120109c7899268cd2b06b024868b43f5841744d))

## [4.519.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.519.0...gridfinity-layout-tool-v4.519.1) (2026-10-19)


### Bug Fixes

* **bin-designer:** seat a slant end support beside a half-offset bin ([#4640](https://github.com/andymai/gridfinity-layout-tool/issues/4640)) ([ab402d6](https://github.com/andymai/gridfinity-layout-tool/commit/ab402d6771a4100389d9ff238e59b4d2e5699ae2))
* **layout:** keep slanted rows in their shared preview and refresh old slant facts ([#4641](https://github.com/andymai/gridfinity-layout-tool/issues/4641)) ([b4fb0ca](https://github.com/andymai/gridfinity-layout-tool/commit/b4fb0caa6708041987900b003478710dbda47401))

## [4.519.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.518.0...gridfinity-layout-tool-v4.519.0) (2026-10-19)


### Features

* **layout:** draw a slant in 2D and on plain bins in 3D ([#4634](https://github.com/andymai/gridfinity-layout-tool/issues/4634)) ([a5ee0be](https://github.com/andymai/gridfinity-layout-tool/commit/a5ee0be5023125f6dc4d1bd33be9cc0b2a9933c4))
* **layout:** flag slanted rows that need attention and match them from the inspector ([#4632](https://github.com/andymai/gridfinity-layout-tool/issues/4632)) ([675d7c7](https://github.com/andymai/gridfinity-layout-tool/commit/675d7c73680490331a0bce902ec1ccee4ec0c7b6))
* **layout:** paint slanted rows with the size brush ([#4635](https://github.com/andymai/gridfinity-layout-tool/issues/4635)) ([b0854b2](https://github.com/andymai/gridfinity-layout-tool/commit/b0854b2d113e7fba4c2261d6e5aa778d32596999))
* **layout:** reserve a slanted bin's end support and keep its column clear ([#4631](https://github.com/andymai/gridfinity-layout-tool/issues/4631)) ([38bab7f](https://github.com/andymai/gridfinity-layout-tool/commit/38bab7f35cc18dad57412299a0d7d22c0023eff7))
* **layout:** show a placed slant and its end support on linked bins in 3D ([#4633](https://github.com/andymai/gridfinity-layout-tool/issues/4633)) ([7e4c71a](https://github.com/andymai/gridfinity-layout-tool/commit/7e4c71a5aa069ef42da315110e27b17f5eb587b8))


### Bug Fixes

* **lid:** let a solid bin take a sliding lid in the recess above its fill ([#4637](https://github.com/andymai/gridfinity-layout-tool/issues/4637)) ([8b10c6b](https://github.com/andymai/gridfinity-layout-tool/commit/8b10c6b7e7f9c0e92f64f3830f2c9b7fdd7fa975))

## [4.518.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.517.0...gridfinity-layout-tool-v4.518.0) (2026-10-18)


### Features

* **bin-designer:** add a Slant section to the designer ([#4629](https://github.com/andymai/gridfinity-layout-tool/issues/4629)) ([a872fb9](https://github.com/andymai/gridfinity-layout-tool/commit/a872fb9e937fe07bba86c430beefc3e48ecaf765))
* **bin-designer:** export an end support with a slanted bin ([#4628](https://github.com/andymai/gridfinity-layout-tool/issues/4628)) ([86bdd52](https://github.com/andymai/gridfinity-layout-tool/commit/86bdd520fd601bf0332d7a7810ee97f8da4cdcdb))
* **bin-designer:** slant a bin's body above its floor ([#4627](https://github.com/andymai/gridfinity-layout-tool/issues/4627)) ([08dde1b](https://github.com/andymai/gridfinity-layout-tool/commit/08dde1bedb45e2ec50ba41c14dc238e187ac4464))
* **layout:** carry a slant on placed bins ([#4630](https://github.com/andymai/gridfinity-layout-tool/issues/4630)) ([dcffddf](https://github.com/andymai/gridfinity-layout-tool/commit/dcffddf11ae08d4f7620cbd999799476d376ed09))

## [4.517.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.516.0...gridfinity-layout-tool-v4.517.0) (2026-10-18)


### Features

* **places:** find a bin from the mobile layouts sheet ([#4621](https://github.com/andymai/gridfinity-layout-tool/issues/4621)) ([2d266e4](https://github.com/andymai/gridfinity-layout-tool/commit/2d266e4d802834f5b72ea0ef708b739c57c1acea))
* **places:** find bins across every layout from the command palette ([#4619](https://github.com/andymai/gridfinity-layout-tool/issues/4619)) ([ce3e4bd](https://github.com/andymai/gridfinity-layout-tool/commit/ce3e4bd66a2f0e9348986e1aba36d79530b10633))
* **places:** give bins a list of what they hold ([#4616](https://github.com/andymai/gridfinity-layout-tool/issues/4616)) ([e6c7434](https://github.com/andymai/gridfinity-layout-tool/commit/e6c743464c72cdb909b69589f6bf75a0bee2ffba))
* **places:** keep a folder's kind through sync ([#4615](https://github.com/andymai/gridfinity-layout-tool/issues/4615)) ([c059a1c](https://github.com/andymai/gridfinity-layout-tool/commit/c059a1c75d86a5d0771799c311a03ec6280a6236))
* **places:** list what a bin holds in the inspector ([#4620](https://github.com/andymai/gridfinity-layout-tool/issues/4620)) ([f846ce6](https://github.com/andymai/gridfinity-layout-tool/commit/f846ce63ae867ae29867f146820ec0981a132031))
* **places:** show what each folder is, and add places ([#4622](https://github.com/andymai/gridfinity-layout-tool/issues/4622)) ([92b7c44](https://github.com/andymai/gridfinity-layout-tool/commit/92b7c44cee106232a9ff4f2ccd6276dd6702a8aa))
* **places:** show where the open layout lives, and announce Places ([#4623](https://github.com/andymai/gridfinity-layout-tool/issues/4623)) ([d36b753](https://github.com/andymai/gridfinity-layout-tool/commit/d36b753f95964ebe4455d8472929f0c554012908))


### Bug Fixes

* **bin-designer:** say where an overhang's flat bottom sits ([#4618](https://github.com/andymai/gridfinity-layout-tool/issues/4618)) ([a1cc8c1](https://github.com/andymai/gridfinity-layout-tool/commit/a1cc8c14fb64f252ad61a306ba8036c75d65e98d))
* **sync:** keep a bin design's overhang through sync and share links ([#4617](https://github.com/andymai/gridfinity-layout-tool/issues/4617)) ([4f308af](https://github.com/andymai/gridfinity-layout-tool/commit/4f308af498c3f14e8b685eb82b284ae126a8b3a5))
* **sync:** keep a bin's clearance, margin and overhang settings ([#4614](https://github.com/andymai/gridfinity-layout-tool/issues/4614)) ([6c58af5](https://github.com/andymai/gridfinity-layout-tool/commit/6c58af5bfaf8a0522019fa226758055fbd6020bd))

## [4.516.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.515.0...gridfinity-layout-tool-v4.516.0) (2026-10-17)


### Features

* **layers:** rest stacked bins on the bins below them ([#4607](https://github.com/andymai/gridfinity-layout-tool/issues/4607)) ([00876b7](https://github.com/andymai/gridfinity-layout-tool/commit/00876b7a14d6d01963e5a2858629cdd9ecd3d2d7))


### Bug Fixes

* **import:** default the print bed size a layout file omits ([#4609](https://github.com/andymai/gridfinity-layout-tool/issues/4609)) ([b48b82f](https://github.com/andymai/gridfinity-layout-tool/commit/b48b82f71b1c9985f6c2be2c65df1d3aadb7a54c))

## [4.515.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.514.0...gridfinity-layout-tool-v4.515.0) (2026-10-17)


### Features

* **bin-designer:** put wall text on the inside face of a wall ([#4603](https://github.com/andymai/gridfinity-layout-tool/issues/4603)) ([e2d9453](https://github.com/andymai/gridfinity-layout-tool/commit/e2d9453416b9e3874760ac9b68301b44e96f21b8))

## [4.514.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.513.0...gridfinity-layout-tool-v4.514.0) (2026-10-16)


### Features

* **seo:** add drawer size pages for IKEA Alex and Milwaukee Packout ([#4594](https://github.com/andymai/gridfinity-layout-tool/issues/4594)) ([c206559](https://github.com/andymai/gridfinity-layout-tool/commit/c20655914165c8800b24d47297e352ca6df231a5))
* **seo:** add drawer size pages for IKEA Kallax, Malm and Helmer ([#4595](https://github.com/andymai/gridfinity-layout-tool/issues/4595)) ([7353f04](https://github.com/andymai/gridfinity-layout-tool/commit/7353f0495ae408df4be42e267d8bf0ecfa961014))
* **seo:** date each content page in the sitemap by its own last edit ([#4599](https://github.com/andymai/gridfinity-layout-tool/issues/4599)) ([1efa8a2](https://github.com/andymai/gridfinity-layout-tool/commit/1efa8a2d710ce5a38a57ec59c54e81f99ea96811))
* **seo:** open the planner sized to a drawer from a link ([#4593](https://github.com/andymai/gridfinity-layout-tool/issues/4593)) ([1fc7a2a](https://github.com/andymai/gridfinity-layout-tool/commit/1fc7a2a950630148ce9c3406124fb9dd5b27c74f))
* **seo:** promise the guide and free planner in the what-is-gridfinity snippet ([#4596](https://github.com/andymai/gridfinity-layout-tool/issues/4596)) ([88a0c5f](https://github.com/andymai/gridfinity-layout-tool/commit/88a0c5f805305dc9cb455416b5516c58d4878f02))


### Bug Fixes

* **community:** return 404 for missing design pages and drop homepage SEO tags ([#4598](https://github.com/andymai/gridfinity-layout-tool/issues/4598)) ([515e666](https://github.com/andymai/gridfinity-layout-tool/commit/515e6663d8e5b180fdf9d4421ff39f730ff294d6))
* **seo:** tidy structured data, descriptions and internal links ([#4600](https://github.com/andymai/gridfinity-layout-tool/issues/4600)) ([a9bdc9d](https://github.com/andymai/gridfinity-layout-tool/commit/a9bdc9db5b4a6cc8ea0ce774a08bd171e360ceed))


### Performance

* **seo:** load content-page hero images eagerly, as WebP ([#4597](https://github.com/andymai/gridfinity-layout-tool/issues/4597)) ([5da8694](https://github.com/andymai/gridfinity-layout-tool/commit/5da86944293caa91dc3314fd5dffcc8c176267c6))

## [4.513.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.512.0...gridfinity-layout-tool-v4.513.0) (2026-10-15)


### Features

* **bin-designer:** let an overhang reach one full grid unit per side ([#4589](https://github.com/andymai/gridfinity-layout-tool/issues/4589)) ([b823277](https://github.com/andymai/gridfinity-layout-tool/commit/b8232775e91ff4413ecc810a89cd7312341209d7))
* **bin-designer:** size a lid in whole height units ([#4590](https://github.com/andymai/gridfinity-layout-tool/issues/4590)) ([96aecd7](https://github.com/andymai/gridfinity-layout-tool/commit/96aecd7e7e6154e39223af2273df5b32f36cc1d5))

## [4.512.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.511.1...gridfinity-layout-tool-v4.512.0) (2026-10-15)


### Features

* **bin-designer:** keep sidebar prose to one line and move explanations behind info dots ([#4583](https://github.com/andymai/gridfinity-layout-tool/issues/4583)) ([c5bea53](https://github.com/andymai/gridfinity-layout-tool/commit/c5bea53546fe4c0af3b8cb9f363a4e0f75f428f2))
* **bin-designer:** one caption style and unique group headings across the sidebar ([#4587](https://github.com/andymai/gridfinity-layout-tool/issues/4587)) ([e2eca22](https://github.com/andymai/gridfinity-layout-tool/commit/e2eca222544c3e74d275a9fbd905659bcc4f0dbe))
* **bin-designer:** one fold row across the sidebar and one-line lid notes ([#4586](https://github.com/andymai/gridfinity-layout-tool/issues/4586)) ([456243e](https://github.com/andymai/gridfinity-layout-tool/commit/456243e91997fb11bba2bac3bf16d9eee03eedc6))
* **bin-designer:** one toggle row for every sidebar setting and one wall picker ([#4584](https://github.com/andymai/gridfinity-layout-tool/issues/4584)) ([2c500d9](https://github.com/andymai/gridfinity-layout-tool/commit/2c500d97b45a77ccc042ba45c387a073247a64bf))
* **bin-designer:** pick the body type and interior mode from icon tiles ([#4585](https://github.com/andymai/gridfinity-layout-tool/issues/4585)) ([471db9c](https://github.com/andymai/gridfinity-layout-tool/commit/471db9cd03e7fd3e028e90c06ef3fb1d0c9c5514))


### Bug Fixes

* **lid:** keep a tall hinged lid's side walls and lift its latch plug clear ([#4579](https://github.com/andymai/gridfinity-layout-tool/issues/4579)) ([1cc1eb8](https://github.com/andymai/gridfinity-layout-tool/commit/1cc1eb86d1bfb5b395c8101f5e592269c03ab1e8))
* **lid:** raise a hinged bin's hinge wall to meet a tall lid ([#4581](https://github.com/andymai/gridfinity-layout-tool/issues/4581)) ([493ce2e](https://github.com/andymai/gridfinity-layout-tool/commit/493ce2eb9b0cbcbb1243ce5971067b74ba8f4ad9))

## [4.511.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.511.0...gridfinity-layout-tool-v4.511.1) (2026-10-14)


### Bug Fixes

* **sync:** clear an outbox entry older than the snapshot a push sent ([#4578](https://github.com/andymai/gridfinity-layout-tool/issues/4578)) ([dd880cc](https://github.com/andymai/gridfinity-layout-tool/commit/dd880cc7f5ffb9a59affd8d645fd8b82e639ed84))

## [4.511.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.510.2...gridfinity-layout-tool-v4.511.0) (2026-10-14)


### Features

* **bin-designer:** show a bin's inside size in the Dimensions panel ([#4573](https://github.com/andymai/gridfinity-layout-tool/issues/4573)) ([727dfd8](https://github.com/andymai/gridfinity-layout-tool/commit/727dfd8dee378a1b493d78df9e0930fece27afbb))

## [4.510.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.510.1...gridfinity-layout-tool-v4.510.2) (2026-10-13)


### Bug Fixes

* **layers:** keep active layer controls reachable at minimum height ([#4565](https://github.com/andymai/gridfinity-layout-tool/issues/4565)) ([d50dcf8](https://github.com/andymai/gridfinity-layout-tool/commit/d50dcf82a97903d78582b777a93cda942085ef4f))

## [4.510.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.510.0...gridfinity-layout-tool-v4.510.1) (2026-10-12)


### Bug Fixes

* **generation:** export the whole bin when the socket fuse misbehaves ([#4560](https://github.com/andymai/gridfinity-layout-tool/issues/4560)) ([ffacf5a](https://github.com/andymai/gridfinity-layout-tool/commit/ffacf5aa8dde9d961f2b721335d913ce881dc372))

## [4.510.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.509.1...gridfinity-layout-tool-v4.510.0) (2026-10-11)


### Features

* **bin-designer:** add adjustable pull tabs with a back recess ([#4553](https://github.com/andymai/gridfinity-layout-tool/issues/4553)) ([33fdf1d](https://github.com/andymai/gridfinity-layout-tool/commit/33fdf1dcbb6919d0c24a7d47960556945628f060))


### Bug Fixes

* **bin-designer:** align previews with compartment space ([#4554](https://github.com/andymai/gridfinity-layout-tool/issues/4554)) ([2d28d22](https://github.com/andymai/gridfinity-layout-tool/commit/2d28d2229b5138432b88d862886044560ff983af))
* **bin-designer:** split bins against the layout's print bed ([#4556](https://github.com/andymai/gridfinity-layout-tool/issues/4556)) ([a651f8e](https://github.com/andymai/gridfinity-layout-tool/commit/a651f8e80e9a78d70bd0888073b11861e4b724a3))
* **community:** check print cost bed fit against the layout's bed ([#4557](https://github.com/andymai/gridfinity-layout-tool/issues/4557)) ([513750d](https://github.com/andymai/gridfinity-layout-tool/commit/513750d80c1537dffb3f45bd350100121742e406))

## [4.509.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.509.0...gridfinity-layout-tool-v4.509.1) (2026-10-09)


### Bug Fixes

* **deps:** raise handlebars past its template-injection advisories ([#4551](https://github.com/andymai/gridfinity-layout-tool/issues/4551)) ([d8fb345](https://github.com/andymai/gridfinity-layout-tool/commit/d8fb3458166366508baf46b1b3e1128507a5dc25))
* **export:** keep the slicer's own print settings for multi-color 3MFs ([#4549](https://github.com/andymai/gridfinity-layout-tool/issues/4549)) ([a597d46](https://github.com/andymai/gridfinity-layout-tool/commit/a597d4674ec129051c83bf05d6f5f0b5155441b8))
* **layout-export:** tell users to Arrange a multi-plate project file ([#4550](https://github.com/andymai/gridfinity-layout-tool/issues/4550)) ([e731329](https://github.com/andymai/gridfinity-layout-tool/commit/e7313297a4c0e7a29b5a104c1bbd3028b426395f))

## [4.509.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.508.0...gridfinity-layout-tool-v4.509.0) (2026-10-09)


### Features

* **bin-designer:** budget imported meshes by triangle count ([#4546](https://github.com/andymai/gridfinity-layout-tool/issues/4546)) ([14d0d72](https://github.com/andymai/gridfinity-layout-tool/commit/14d0d7221be70339596f98269087cc1c0047934a))
* **community:** publish designs naming mesh files by reference ([#4544](https://github.com/andymai/gridfinity-layout-tool/issues/4544)) ([44c756f](https://github.com/andymai/gridfinity-layout-tool/commit/44c756f80c55bafaf0f1967a46164589a86ffa61))

## [4.508.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.507.0...gridfinity-layout-tool-v4.508.0) (2026-10-08)


### Features

* **share:** layout shares carry mesh files by reference ([#4542](https://github.com/andymai/gridfinity-layout-tool/issues/4542)) ([9563872](https://github.com/andymai/gridfinity-layout-tool/commit/956387278b5b953473e202e2e1fe2e586a0c0a5a))
* **sync:** sync whole-STL designs across devices ([#4540](https://github.com/andymai/gridfinity-layout-tool/issues/4540)) ([f0a6468](https://github.com/andymai/gridfinity-layout-tool/commit/f0a6468dcde682205705b2ca5736eca15e388b1b))


### Bug Fixes

* **designer:** offer label plates where the bin is downloaded ([#4543](https://github.com/andymai/gridfinity-layout-tool/issues/4543)) ([9a34aea](https://github.com/andymai/gridfinity-layout-tool/commit/9a34aea0f5e701bceec7c38954692d1d31184cd9))

## [4.507.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.506.0...gridfinity-layout-tool-v4.507.0) (2026-10-08)


### Features

* **mesh:** store imported meshes once on the device and share them by reference ([#4532](https://github.com/andymai/gridfinity-layout-tool/issues/4532)) ([e600923](https://github.com/andymai/gridfinity-layout-tool/commit/e600923d0aead4f4cba0d4b91114808610d2c1c3))
* **sync:** sync mesh files by reference when server store is enabled ([#4538](https://github.com/andymai/gridfinity-layout-tool/issues/4538)) ([9ce9a2c](https://github.com/andymai/gridfinity-layout-tool/commit/9ce9a2c33b5ddb6141a875915526f7aac58a9ff9))


### Bug Fixes

* **ci:** restore main coverage tests and build ([#4539](https://github.com/andymai/gridfinity-layout-tool/issues/4539)) ([d3eb3ee](https://github.com/andymai/gridfinity-layout-tool/commit/d3eb3eefd77519ed32bae9bbe36682f30e33417e))

## [4.506.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.505.1...gridfinity-layout-tool-v4.506.0) (2026-10-08)


### Features

* **api:** store imported meshes once by content hash ([#4530](https://github.com/andymai/gridfinity-layout-tool/issues/4530)) ([4a59c8e](https://github.com/andymai/gridfinity-layout-tool/commit/4a59c8ecdd1634688f4f8123db61d1598c2e0253))
* **bin-designer:** print a cutout fit test as outlines only ([#4522](https://github.com/andymai/gridfinity-layout-tool/issues/4522)) ([7d367ae](https://github.com/andymai/gridfinity-layout-tool/commit/7d367aed8f762eb6d2909b74184bc58bedc02d28)), closes [#4517](https://github.com/andymai/gridfinity-layout-tool/issues/4517)
* **bin-designer:** show the layout's drawer-margin overhang read-only ([#4527](https://github.com/andymai/gridfinity-layout-tool/issues/4527)) ([c66d5cb](https://github.com/andymai/gridfinity-layout-tool/commit/c66d5cbd2929a8fdaec8fe45a8b3521fcd7506f4))
* **generation:** chamfer a nested pocket where it opens onto the floor around it ([#4531](https://github.com/andymai/gridfinity-layout-tool/issues/4531)) ([d4b854f](https://github.com/andymai/gridfinity-layout-tool/commit/d4b854f2aa208362fe091d8a1932dc6faec962b2))


### Bug Fixes

* **bin-designer:** rename an imported or Workshop design without rewriting its size ([#4529](https://github.com/andymai/gridfinity-layout-tool/issues/4529)) ([6fd60f2](https://github.com/andymai/gridfinity-layout-tool/commit/6fd60f223b6801ec76cd855393bda600947de1bd))
* **bin-inspector:** disable drawer-margin extension for imported-mesh and assembly designs ([#4523](https://github.com/andymai/gridfinity-layout-tool/issues/4523)) ([1a5b368](https://github.com/andymai/gridfinity-layout-tool/commit/1a5b368c87ec6f35c624d14dedbd4e219b80edf1))
* **generation:** bound path cutout crossing checks ([#4534](https://github.com/andymai/gridfinity-layout-tool/issues/4534)) ([a52e9dd](https://github.com/andymai/gridfinity-layout-tool/commit/a52e9dd01a7599ee8969909c0f427ab982f31668))
* **generation:** keep a path pocket's entry chamfer and clearance at tight curves ([#4525](https://github.com/andymai/gridfinity-layout-tool/issues/4525)) ([3432e72](https://github.com/andymai/gridfinity-layout-tool/commit/3432e7206b7c3b8a1feacd4ce1985a4d25e901e7))
* **share:** send assembly designs with a shared layout ([#4524](https://github.com/andymai/gridfinity-layout-tool/issues/4524)) ([ffd6084](https://github.com/andymai/gridfinity-layout-tool/commit/ffd608407ab80dc5004fb880ca1e6e1d542f983e))
* **sync:** keep imported-mesh design versions out of cloud sync ([#4526](https://github.com/andymai/gridfinity-layout-tool/issues/4526)) ([4bb89a7](https://github.com/andymai/gridfinity-layout-tool/commit/4bb89a78c903953deb30740665b0085143e8647d))

## [4.505.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.505.0...gridfinity-layout-tool-v4.505.1) (2026-10-07)


### Bug Fixes

* **bin-designer:** align top and bottom edges the right way up in the cutout editor ([#4518](https://github.com/andymai/gridfinity-layout-tool/issues/4518)) ([44541c9](https://github.com/andymai/gridfinity-layout-tool/commit/44541c95c50b5ad1078ab2bdd47ca5bd0591908c)), closes [#4516](https://github.com/andymai/gridfinity-layout-tool/issues/4516)
* **grid-editor:** hang drawer-margin overhangs from the bin body in the 3D preview ([#4520](https://github.com/andymai/gridfinity-layout-tool/issues/4520)) ([0a31600](https://github.com/andymai/gridfinity-layout-tool/commit/0a3160059a0113b53744f76e9823c49ef8208ff2))

## [4.505.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.504.0...gridfinity-layout-tool-v4.505.0) (2026-10-07)


### Features

* **bin-designer:** rotate lid text in quarter turns ([#4503](https://github.com/andymai/gridfinity-layout-tool/issues/4503)) ([a958403](https://github.com/andymai/gridfinity-layout-tool/commit/a958403a0a9eb5614860d7c87f9ced7535a1cd17))


### Bug Fixes

* **bin-designer:** price a solid bin's fill under nesting trays and overhangs ([#4510](https://github.com/andymai/gridfinity-layout-tool/issues/4510)) ([fb42f11](https://github.com/andymai/gridfinity-layout-tool/commit/fb42f11de201784a92af6b5c3caf6b4a9e70977a))
* **bin-designer:** price flat and tray bins without a socket ([#4509](https://github.com/andymai/gridfinity-layout-tool/issues/4509)) ([923b2f2](https://github.com/andymai/gridfinity-layout-tool/commit/923b2f2e948e9a3979192008130a732bac8e440d))
* **bins:** keep the low-profile ridge relief off the feet's top faces ([#4504](https://github.com/andymai/gridfinity-layout-tool/issues/4504)) ([a680b56](https://github.com/andymai/gridfinity-layout-tool/commit/a680b56cb60c792a914f01082aa925aa35c4c879))
* **bins:** level a low-profile overhang's underside with the ridge relief ([#4505](https://github.com/andymai/gridfinity-layout-tool/issues/4505)) ([a214503](https://github.com/andymai/gridfinity-layout-tool/commit/a2145038f4e1c76273bcd82734a628bfbecd54a1))
* **deps:** raise source-map-js past its event-loop advisory ([#4507](https://github.com/andymai/gridfinity-layout-tool/issues/4507)) ([81c91e8](https://github.com/andymai/gridfinity-layout-tool/commit/81c91e8bba0a20ddc2da18a06028c8b8af961d80))
* **generation:** build a flat base's floor a wall thick ([#4506](https://github.com/andymai/gridfinity-layout-tool/issues/4506)) ([a45ce55](https://github.com/andymai/gridfinity-layout-tool/commit/a45ce554d86cf071192f50075263492cef2a4611))
* **generation:** seat the instant draft's floor where the exact bin's is ([#4508](https://github.com/andymai/gridfinity-layout-tool/issues/4508)) ([943d2cc](https://github.com/andymai/gridfinity-layout-tool/commit/943d2cce672555631e02b7d70fb95964b1303e04))

## [4.504.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.503.5...gridfinity-layout-tool-v4.504.0) (2026-10-06)


### Features

* **baseplate:** add underside magnets at pocket junctions ([#4476](https://github.com/andymai/gridfinity-layout-tool/issues/4476)) ([25d77cc](https://github.com/andymai/gridfinity-layout-tool/commit/25d77cc288967976911e284f8794e421e1f73211))
* **baseplate:** give each layout its own baseplate design ([#4495](https://github.com/andymai/gridfinity-layout-tool/issues/4495)) ([56af46e](https://github.com/andymai/gridfinity-layout-tool/commit/56af46e3a055382eef97e1cf15df00d2da67f953))
* **bin-designer:** add a lid fill option for friction and magnetic lids ([#4477](https://github.com/andymai/gridfinity-layout-tool/issues/4477)) ([6ffea5a](https://github.com/andymai/gridfinity-layout-tool/commit/6ffea5a7d73beb215e3a66171e14bdd0e82a811d))


### Bug Fixes

* **baseplate:** save plate settings to the library before the thumbnail ([#4490](https://github.com/andymai/gridfinity-layout-tool/issues/4490)) ([b14d08f](https://github.com/andymai/gridfinity-layout-tool/commit/b14d08f60a1a51b563b7efd17df752aa981344c4))
* **baseplate:** seat underside magnets flush and keep a plate past a bad setting ([#4497](https://github.com/andymai/gridfinity-layout-tool/issues/4497)) ([584ea7f](https://github.com/andymai/gridfinity-layout-tool/commit/584ea7ffa4183fcc97e2f512600afdd8233854f7))
* **baseplate:** stop the library load reverting plate edits ([#4484](https://github.com/andymai/gridfinity-layout-tool/issues/4484)) ([48189df](https://github.com/andymai/gridfinity-layout-tool/commit/48189df5a02f1842522bc2dd1f3777d68c0cb8cc))
* **bin-designer:** keep cutout editor grid dots visible at every zoom ([#4482](https://github.com/andymai/gridfinity-layout-tool/issues/4482)) ([f796d21](https://github.com/andymai/gridfinity-layout-tool/commit/f796d21903dcc996b13e39e2525fc6b7ff00a441))
* **bin-designer:** make print estimates follow wall thickness ([#4483](https://github.com/andymai/gridfinity-layout-tool/issues/4483)) ([6ea15d3](https://github.com/andymai/gridfinity-layout-tool/commit/6ea15d3738440d03c642595a9cf8341d26475187))
* **bin-designer:** show lid cutouts at their depth through the fill plug ([#4496](https://github.com/andymai/gridfinity-layout-tool/issues/4496)) ([f1d213a](https://github.com/andymai/gridfinity-layout-tool/commit/f1d213a0c66dacd81f28d437e7c0dbbdd4edb994))
* **drawer:** label an unmeasured size as the grid's, and show a measured height as typed ([#4493](https://github.com/andymai/gridfinity-layout-tool/issues/4493)) ([1018f28](https://github.com/andymai/gridfinity-layout-tool/commit/1018f28b17f244c5383b58f9aa969e412ce8a8ed))
* **sync:** keep a layout's measured drawer, plate settings and design link ([#4494](https://github.com/andymai/gridfinity-layout-tool/issues/4494)) ([e81726f](https://github.com/andymai/gridfinity-layout-tool/commit/e81726f78b68bb0a145e8d20320fc31c2db17557))

## [4.503.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.503.4...gridfinity-layout-tool-v4.503.5) (2026-10-05)


### Bug Fixes

* **baseplate:** flag a synced plate larger than the measured drawer ([#4478](https://github.com/andymai/gridfinity-layout-tool/issues/4478)) ([0483bdf](https://github.com/andymai/gridfinity-layout-tool/commit/0483bdf7e04dd5fc459ca2eb97ef3239f42c222c))
* **labels:** keep a full-width plate on bins with thick walls ([#4475](https://github.com/andymai/gridfinity-layout-tool/issues/4475)) ([57c15f6](https://github.com/andymai/gridfinity-layout-tool/commit/57c15f6fbb5ceb7aa4a5b7fff265020d7f6c8de6))

## [4.503.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.503.3...gridfinity-layout-tool-v4.503.4) (2026-10-04)


### Bug Fixes

* **lid:** stop the sliding lid's entry window biting a lipless bin's corners ([#4467](https://github.com/andymai/gridfinity-layout-tool/issues/4467)) ([9484575](https://github.com/andymai/gridfinity-layout-tool/commit/9484575664abe02ab25a7e6c5937528cb41fa430))

## [4.503.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.503.2...gridfinity-layout-tool-v4.503.3) (2026-10-04)


### Performance

* **generation:** build only the floor holes for detachable-feet bins ([#4462](https://github.com/andymai/gridfinity-layout-tool/issues/4462)) ([a21d5fb](https://github.com/andymai/gridfinity-layout-tool/commit/a21d5fb14dfadf457537bd48b95590eda98d99de))
* **generation:** cache kumiko cutters as one set per key ([#4464](https://github.com/andymai/gridfinity-layout-tool/issues/4464)) ([0f8729b](https://github.com/andymai/gridfinity-layout-tool/commit/0f8729b52736c9ecc1ac62573bb1aaf4844ad1f4))
* **generation:** cache the floor-pattern carve of the base socket ([#4463](https://github.com/andymai/gridfinity-layout-tool/issues/4463)) ([f50d9ea](https://github.com/andymai/gridfinity-layout-tool/commit/f50d9ea2ddde74f6978ddeb824dec1a36963f3ee))
* **generation:** carve the base socket one cell at a time ([#4469](https://github.com/andymai/gridfinity-layout-tool/issues/4469)) ([6ab8f15](https://github.com/andymai/gridfinity-layout-tool/commit/6ab8f15ed13d2b44fc42f9210b87a1ee09ca067f))

## [4.503.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.503.1...gridfinity-layout-tool-v4.503.2) (2026-10-03)


### Bug Fixes

* **deps:** remove braces from the tree to clear its stack-overflow advisory ([#4460](https://github.com/andymai/gridfinity-layout-tool/issues/4460)) ([33ff7dd](https://github.com/andymai/gridfinity-layout-tool/commit/33ff7dd364f4f89c500963d16548eb2202a28a1e))
* **layouts:** keep dialogs and menus from acting on the list behind them ([#4459](https://github.com/andymai/gridfinity-layout-tool/issues/4459)) ([d3518e9](https://github.com/andymai/gridfinity-layout-tool/commit/d3518e91521cc27b2cfb632ee94caadab750d2b4))
* **lid:** keep the sliding lid's entry wall whole at every wall thickness ([#4454](https://github.com/andymai/gridfinity-layout-tool/issues/4454)) ([504c6aa](https://github.com/andymai/gridfinity-layout-tool/commit/504c6aa304201d7c36d0fdbb2a43415f7bf6be66))

## [4.503.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.503.0...gridfinity-layout-tool-v4.503.1) (2026-10-03)


### Bug Fixes

* **analytics:** drop Safari extension errors behind masked script URLs ([#4456](https://github.com/andymai/gridfinity-layout-tool/issues/4456)) ([69156a5](https://github.com/andymai/gridfinity-layout-tool/commit/69156a5942452a011896d87082bdb499b3eb0ce3)), closes [#4449](https://github.com/andymai/gridfinity-layout-tool/issues/4449) [#4450](https://github.com/andymai/gridfinity-layout-tool/issues/4450)

## [4.503.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.502.0...gridfinity-layout-tool-v4.503.0) (2026-10-02)


### Features

* **baseplate:** low-profile base for more room inside bins ([#4452](https://github.com/andymai/gridfinity-layout-tool/issues/4452)) ([47ce47e](https://github.com/andymai/gridfinity-layout-tool/commit/47ce47eca59a6d656067a278d40f1be67ceb89c8))

## [4.502.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.501.0...gridfinity-layout-tool-v4.502.0) (2026-10-02)


### Features

* **bin-designer:** text color and flat finish on lids and label plates ([#4445](https://github.com/andymai/gridfinity-layout-tool/issues/4445)) ([5693dd7](https://github.com/andymai/gridfinity-layout-tool/commit/5693dd7ca4522d2ddcba73c11089920adcd9aa2a))


### Bug Fixes

* **generation:** budget preview time per finger-scoop ramp ([#4448](https://github.com/andymai/gridfinity-layout-tool/issues/4448)) ([19a5141](https://github.com/andymai/gridfinity-layout-tool/commit/19a5141e697e9745fd6386a35945aeede9d4b801))

## [4.501.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.500.0...gridfinity-layout-tool-v4.501.0) (2026-10-01)


### Features

* **bin-designer:** flat text finish for multi-color prints ([#4443](https://github.com/andymai/gridfinity-layout-tool/issues/4443)) ([0b4b1e1](https://github.com/andymai/gridfinity-layout-tool/commit/0b4b1e1a3e922cb2b7cbd9cfea8207250d115b9c))

## [4.500.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.499.0...gridfinity-layout-tool-v4.500.0) (2026-09-30)


### Features

* **bins:** let the label plates be hidden from the 3D preview ([#4435](https://github.com/andymai/gridfinity-layout-tool/issues/4435)) ([16d53a9](https://github.com/andymai/gridfinity-layout-tool/commit/16d53a97080e36ae8aca81a448426353fc391fb7))
* **labels:** optional tweezer removal hole on click-in label sockets ([#4437](https://github.com/andymai/gridfinity-layout-tool/issues/4437)) ([0160258](https://github.com/andymai/gridfinity-layout-tool/commit/01602585a4f684dd5ca7a738ac16662dfe4d35cd))


### Bug Fixes

* **collab:** don't write to a room that granted read access only ([#4434](https://github.com/andymai/gridfinity-layout-tool/issues/4434)) ([d48bdc5](https://github.com/andymai/gridfinity-layout-tool/commit/d48bdc50023afd7927a717d6dc7511196c46b9c0))
* **deps:** raise override floors past new brace-expansion, undici, dompurify and serialize-javascript advisories ([#4441](https://github.com/andymai/gridfinity-layout-tool/issues/4441)) ([45d21f5](https://github.com/andymai/gridfinity-layout-tool/commit/45d21f5f10d986c04e2059b51ecad1e581d746cb))
* **generation:** treat a missing WebAssembly global as an unsupported browser ([#4433](https://github.com/andymai/gridfinity-layout-tool/issues/4433)) ([9de9659](https://github.com/andymai/gridfinity-layout-tool/commit/9de9659643a813f02909a145dbe22db6469038ac))
* **split:** seat wall keys and the floor scarf on a tapered overhang wall ([#4436](https://github.com/andymai/gridfinity-layout-tool/issues/4436)) ([6161cfb](https://github.com/andymai/gridfinity-layout-tool/commit/6161cfbe9f1dd04d36d91ea4af98054ea2ea3920))
* **split:** size connectors off the cells a custom-shaped cut meets ([#4439](https://github.com/andymai/gridfinity-layout-tool/issues/4439)) ([0516ec3](https://github.com/andymai/gridfinity-layout-tool/commit/0516ec37c7faf97069095343c383bfa6769bbec6))

## [4.499.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.498.2...gridfinity-layout-tool-v4.499.0) (2026-09-28)


### Features

* **bins:** print label supports in the body colour by default ([#4422](https://github.com/andymai/gridfinity-layout-tool/issues/4422)) ([60ad264](https://github.com/andymai/gridfinity-layout-tool/commit/60ad264d547ed8a9f086707ca9f127e5ccf8299f))


### Bug Fixes

* **analytics:** drop a writing-assistant extension's RPC timeout rejections ([#4418](https://github.com/andymai/gridfinity-layout-tool/issues/4418)) ([9462265](https://github.com/andymai/gridfinity-layout-tool/commit/94622650a52b0396a666e839b0bbf2bd2c322cfc))
* **analytics:** match posthog-js's transport timeout by its bare message ([#4408](https://github.com/andymai/gridfinity-layout-tool/issues/4408)) ([7ad29b2](https://github.com/andymai/gridfinity-layout-tool/commit/7ad29b26f1dc7ded9bbf45cafd1e99ebd278b9ee))
* **bins:** call the text colour zone "Text", since it colours embossed text too ([#4409](https://github.com/andymai/gridfinity-layout-tool/issues/4409)) ([5608c23](https://github.com/andymai/gridfinity-layout-tool/commit/5608c231e1ff9e20f160ae9678e3ac82d59603fc))
* **deps:** raise the fast-uri override past GHSA-58mr-gqgx-xq4g ([#4423](https://github.com/andymai/gridfinity-layout-tool/issues/4423)) ([538a9e0](https://github.com/andymai/gridfinity-layout-tool/commit/538a9e055f7cf3543ff8de6dc80d283d5e4405bc))

## [4.498.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.498.1...gridfinity-layout-tool-v4.498.2) (2026-09-28)


### Bug Fixes

* **bins:** give every row a swappable plate when compartments are too narrow ([#4395](https://github.com/andymai/gridfinity-layout-tool/issues/4395)) ([67473a8](https://github.com/andymai/gridfinity-layout-tool/commit/67473a86c9ccb5293f7a9a6a539afc2e97973217))
* **bins:** say why a divider stops at auto on a lipped bin ([#4394](https://github.com/andymai/gridfinity-layout-tool/issues/4394)) ([84d27e8](https://github.com/andymai/gridfinity-layout-tool/commit/84d27e8cd66623903b573dc51bc70f27c8af67e2))

## [4.498.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.498.0...gridfinity-layout-tool-v4.498.1) (2026-09-27)


### Bug Fixes

* **bins:** give a custom shape the standard floor height ([#4390](https://github.com/andymai/gridfinity-layout-tool/issues/4390)) ([301bdd2](https://github.com/andymai/gridfinity-layout-tool/commit/301bdd23f428fb5c6403712e41525ce7defe483a))
* **bins:** keep patterns clear of scoops on every wall ([#4389](https://github.com/andymai/gridfinity-layout-tool/issues/4389)) ([11f8364](https://github.com/andymai/gridfinity-layout-tool/commit/11f8364f0ec4f84c9b3c8bc795f1372b10423147))

## [4.498.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.497.2...gridfinity-layout-tool-v4.498.0) (2026-09-27)


### Features

* **bins:** carry the interior fillet up a scoop's sides ([#4385](https://github.com/andymai/gridfinity-layout-tool/issues/4385)) ([b7bfd60](https://github.com/andymai/gridfinity-layout-tool/commit/b7bfd600a552995f112d8fc79f8d661a3769fe0e))
* **bins:** round every compartment's interior with an interior fillet ([#4384](https://github.com/andymai/gridfinity-layout-tool/issues/4384)) ([ea32209](https://github.com/andymai/gridfinity-layout-tool/commit/ea3220939b3ab5c3faff65ff3ce5ed335b3fd609))


### Bug Fixes

* **bins:** start a divider's scoop on the divider's face ([#4386](https://github.com/andymai/gridfinity-layout-tool/issues/4386)) ([c7183a0](https://github.com/andymai/gridfinity-layout-tool/commit/c7183a0492b1b99da2e83d64389033695bd80395))

## [4.497.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.497.1...gridfinity-layout-tool-v4.497.2) (2026-09-25)


### Bug Fixes

* **mobile:** cancel the bottom sheet's dismiss timer on unmount ([#4381](https://github.com/andymai/gridfinity-layout-tool/issues/4381)) ([dff3a99](https://github.com/andymai/gridfinity-layout-tool/commit/dff3a99e571782f4a98028981a765d408db5e196))

## [4.497.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.497.0...gridfinity-layout-tool-v4.497.1) (2026-09-24)


### Bug Fixes

* **analytics:** drop multi-frame injected-script throws ([#4379](https://github.com/andymai/gridfinity-layout-tool/issues/4379)) ([d599ac2](https://github.com/andymai/gridfinity-layout-tool/commit/d599ac203127c43effaeacdab638845eef66541f))

## [4.497.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.496.3...gridfinity-layout-tool-v4.497.0) (2026-09-23)


### Features

* **bin-designer:** add a flat finish for the stacking lip peak ([#4360](https://github.com/andymai/gridfinity-layout-tool/issues/4360)) ([4d922e1](https://github.com/andymai/gridfinity-layout-tool/commit/4d922e166bfb8a3a1d9fe1f733fa6eccde2247fe))


### Bug Fixes

* **analytics:** drop injected-script throws with no resolvable frame ([#4364](https://github.com/andymai/gridfinity-layout-tool/issues/4364)) ([aee1c16](https://github.com/andymai/gridfinity-layout-tool/commit/aee1c166f8b4d831301a9c0cdbfbfe7a49fa78ef))
* **analytics:** group errors from browsers below the runtime floor ([#4372](https://github.com/andymai/gridfinity-layout-tool/issues/4372)) ([59103d9](https://github.com/andymai/gridfinity-layout-tool/commit/59103d959418bf88d97d4021fe1735f895222111))
* **collab:** detect the room owner by Liveblocks user id ([#4375](https://github.com/andymai/gridfinity-layout-tool/issues/4375)) ([c69f599](https://github.com/andymai/gridfinity-layout-tool/commit/c69f59986b827c1c94ff254b6b73bab12a177c38))
* **collab:** tolerate a room with no metadata in presence ([#4370](https://github.com/andymai/gridfinity-layout-tool/issues/4370)) ([f1fb948](https://github.com/andymai/gridfinity-layout-tool/commit/f1fb9480277edf73d3af872814ab07efcfa42b9a))
* **export:** load multi-color 3MFs cleanly in Bambu and color tab text ([#4374](https://github.com/andymai/gridfinity-layout-tool/issues/4374)) ([18109ca](https://github.com/andymai/gridfinity-layout-tool/commit/18109cac18b73705e8801b12f8bd20b1d1f92d89)), closes [#4368](https://github.com/andymai/gridfinity-layout-tool/issues/4368)
* **generation:** open the sliding lid's entry so the plate can be inserted ([#4359](https://github.com/andymai/gridfinity-layout-tool/issues/4359)) ([50a6aeb](https://github.com/andymai/gridfinity-layout-tool/commit/50a6aebaf1e34721b58e5808e6daa02524ef6f63))
* **generation:** recognise Firefox's wording for a kernel it cannot compile ([#4371](https://github.com/andymai/gridfinity-layout-tool/issues/4371)) ([d48a295](https://github.com/andymai/gridfinity-layout-tool/commit/d48a29509a40fdc997918f92fef710b791779c0d))
* **print-export:** close open edges in colored lip exports and declare the Bambu namespace ([#4376](https://github.com/andymai/gridfinity-layout-tool/issues/4376)) ([11b8877](https://github.com/andymai/gridfinity-layout-tool/commit/11b88773fde2694a1094805b0d3ae24685baaeb6))
* **share:** read a just-changed permission ahead of the blob CDN ([#4373](https://github.com/andymai/gridfinity-layout-tool/issues/4373)) ([d1e91b1](https://github.com/andymai/gridfinity-layout-tool/commit/d1e91b16770ad9518805ced84d15395848da7336))

## [4.496.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.496.2...gridfinity-layout-tool-v4.496.3) (2026-09-22)


### Bug Fixes

* **cloud-share:** re-share layouts whose old share can't be managed ([#4358](https://github.com/andymai/gridfinity-layout-tool/issues/4358)) ([d403098](https://github.com/andymai/gridfinity-layout-tool/commit/d40309870997d915bb22ba9779615b87d61bcfaf))
* **cloud-share:** record created shares and activate new layouts ([#4357](https://github.com/andymai/gridfinity-layout-tool/issues/4357)) ([54a0ee9](https://github.com/andymai/gridfinity-layout-tool/commit/54a0ee92c4ebe48df099c2b68229265228e9de89))

## [4.496.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.496.1...gridfinity-layout-tool-v4.496.2) (2026-09-21)


### Bug Fixes

* **deps:** dedupe @napi-rs/wasm-runtime in lockfile ([#4353](https://github.com/andymai/gridfinity-layout-tool/issues/4353)) ([542a8de](https://github.com/andymai/gridfinity-layout-tool/commit/542a8de3e8b18f74f95aaeb688ee2f9214453297))

## [4.496.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.496.0...gridfinity-layout-tool-v4.496.1) (2026-09-21)


### Bug Fixes

* **analytics:** filter posthog transport timeout exceptions ([#4342](https://github.com/andymai/gridfinity-layout-tool/issues/4342)) ([b4a0e31](https://github.com/andymai/gridfinity-layout-tool/commit/b4a0e31ada7943e4d6577ff1feac6c036d985053))
* **baseplate:** seat stacked plates by the socket lattice ([#4341](https://github.com/andymai/gridfinity-layout-tool/issues/4341)) ([39ed4ba](https://github.com/andymai/gridfinity-layout-tool/commit/39ed4bafc3b2a54f26253213506cfb906d80ffd3))

## [4.496.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.495.0...gridfinity-layout-tool-v4.496.0) (2026-09-20)


### Features

* **bin-designer:** open any pocket shape through the wall, as a channel or a tunnel ([#4336](https://github.com/andymai/gridfinity-layout-tool/issues/4336)) ([f09e2b1](https://github.com/andymai/gridfinity-layout-tool/commit/f09e2b18cf790cf4d7c5a5f83d9c75f8fca3849a))
* **bin-designer:** open mesh imprints through the wall ([#4338](https://github.com/andymai/gridfinity-layout-tool/issues/4338)) ([1e0ac9f](https://github.com/andymai/gridfinity-layout-tool/commit/1e0ac9f7554692f8839f82ea30301dd8ec618e46))
* **bin-designer:** open pockets through the walls of custom-shape bins ([#4337](https://github.com/andymai/gridfinity-layout-tool/issues/4337)) ([51e1e04](https://github.com/andymai/gridfinity-layout-tool/commit/51e1e04c69731985b0c27a18432730a67a358a2a))


### Bug Fixes

* **whats-new:** say plainly what open sides do ([#4335](https://github.com/andymai/gridfinity-layout-tool/issues/4335)) ([60415c3](https://github.com/andymai/gridfinity-layout-tool/commit/60415c3ee0f85cf8e422da935c1afda48c269e72))

## [4.495.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.494.1...gridfinity-layout-tool-v4.495.0) (2026-09-19)


### Features

* **bin-designer:** open rectangle pockets through the wall on solid bins ([#4331](https://github.com/andymai/gridfinity-layout-tool/issues/4331)) ([37eef75](https://github.com/andymai/gridfinity-layout-tool/commit/37eef755eba2d903f9d76bc333f6f449b76ab36d))

## [4.494.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.494.0...gridfinity-layout-tool-v4.494.1) (2026-09-18)


### Bug Fixes

* **generation:** clear the lid's seating band on removable dividers ([#4327](https://github.com/andymai/gridfinity-layout-tool/issues/4327)) ([d308575](https://github.com/andymai/gridfinity-layout-tool/commit/d308575d95e52f1bb0435c8ea803696946199b62))
* **sync:** carry the storage error cause when a remote apply fails ([#4326](https://github.com/andymai/gridfinity-layout-tool/issues/4326)) ([a5985b5](https://github.com/andymai/gridfinity-layout-tool/commit/a5985b553bcfdb483cbdae3bda515fbad699923f))

## [4.494.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.493.0...gridfinity-layout-tool-v4.494.0) (2026-09-17)


### Features

* **generation:** crush ribs and a chamfered mouth for magnet holes ([#4316](https://github.com/andymai/gridfinity-layout-tool/issues/4316)) ([1964764](https://github.com/andymai/gridfinity-layout-tool/commit/1964764297ae46fcd3393fadd25472a00f8fdafe)), closes [#4312](https://github.com/andymai/gridfinity-layout-tool/issues/4312)


### Bug Fixes

* **bin-designer:** keep a stale segment hover from crashing the path editor ([#4317](https://github.com/andymai/gridfinity-layout-tool/issues/4317)) ([cc69871](https://github.com/andymai/gridfinity-layout-tool/commit/cc69871f8e42e02da986eed6fbcfc8a83077ca14)), closes [#4311](https://github.com/andymai/gridfinity-layout-tool/issues/4311)
* **bin-designer:** let width and depth step down to 0.5 on both axes ([#4319](https://github.com/andymai/gridfinity-layout-tool/issues/4319)) ([e807683](https://github.com/andymai/gridfinity-layout-tool/commit/e807683a06e431f2ea4b33381577253f423d88d0))
* **generation:** keep a finger scoop's full rise against a tapered wall ([#4320](https://github.com/andymai/gridfinity-layout-tool/issues/4320)) ([8883d2a](https://github.com/andymai/gridfinity-layout-tool/commit/8883d2a03ff699abd2e46cafeaab259e36cb40ae)), closes [#4318](https://github.com/andymai/gridfinity-layout-tool/issues/4318)
* **generation:** keep the base socket in the preview under an STL cutout ([#4314](https://github.com/andymai/gridfinity-layout-tool/issues/4314)) ([b76af71](https://github.com/andymai/gridfinity-layout-tool/commit/b76af71193746fdaa1a886aefd00834b1f0b90aa))

## [4.493.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.492.3...gridfinity-layout-tool-v4.493.0) (2026-09-16)


### Features

* **bin-designer:** allow handles on the unslotted walls of a slotted bin ([#4308](https://github.com/andymai/gridfinity-layout-tool/issues/4308)) ([1f49af5](https://github.com/andymai/gridfinity-layout-tool/commit/1f49af51777edc2e38f28aafac849ebf5360958f))
* **print-export:** fit a bin to the print bed in either orientation ([#4307](https://github.com/andymai/gridfinity-layout-tool/issues/4307)) ([b3cef39](https://github.com/andymai/gridfinity-layout-tool/commit/b3cef39d68aaf66b707cedf4984f611340b0535f))

## [4.492.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.492.2...gridfinity-layout-tool-v4.492.3) (2026-09-16)


### Bug Fixes

* **generation:** clip finger scoops in the cavity frame under an asymmetric taper ([#4301](https://github.com/andymai/gridfinity-layout-tool/issues/4301)) ([5747840](https://github.com/andymai/gridfinity-layout-tool/commit/5747840db29e881bff18a49dc19e47f197942557)), closes [#4299](https://github.com/andymai/gridfinity-layout-tool/issues/4299)

## [4.492.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.492.1...gridfinity-layout-tool-v4.492.2) (2026-09-16)


### Bug Fixes

* **export:** budget a split export for its per-piece cuts ([#4297](https://github.com/andymai/gridfinity-layout-tool/issues/4297)) ([f120991](https://github.com/andymai/gridfinity-layout-tool/commit/f1209918f278ef78a9d284cf8f0a1b1227c08472))
* **generation:** keep a retired bridge's init failure from tearing down its replacement ([#4296](https://github.com/andymai/gridfinity-layout-tool/issues/4296)) ([b31821b](https://github.com/andymai/gridfinity-layout-tool/commit/b31821b6704e305598500bb1ffa4f8bfa056ccc7))

## [4.492.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.492.0...gridfinity-layout-tool-v4.492.1) (2026-09-15)


### Bug Fixes

* **generation:** rebuild the baseplate pocket and bin foot to the Gridfinity profile ([#4291](https://github.com/andymai/gridfinity-layout-tool/issues/4291)) ([491ca4b](https://github.com/andymai/gridfinity-layout-tool/commit/491ca4bfa1e5964e54cf396994d68427a2e4f6aa))
* **lid:** floor a hinged lid's plate so the flipped export prints flat ([#4288](https://github.com/andymai/gridfinity-layout-tool/issues/4288)) ([a8ce832](https://github.com/andymai/gridfinity-layout-tool/commit/a8ce8321e3b5a81b652a4d05b2980776a653330b))
* **lid:** keep the lid controls reachable while a blocker disables the toggle ([#4287](https://github.com/andymai/gridfinity-layout-tool/issues/4287)) ([4570645](https://github.com/andymai/gridfinity-layout-tool/commit/45706451ba30ea926d4b84f7341ba21e4e58c932))
* **lid:** keep the thickness stepper's bounds consistent with the hinge floor ([#4290](https://github.com/andymai/gridfinity-layout-tool/issues/4290)) ([f2b6a16](https://github.com/andymai/gridfinity-layout-tool/commit/f2b6a1693f8bfbe4994301135d8e9f99d081e15f))
* **lid:** rebuild the stack grid as a trimmed baseplate pocket ([#4294](https://github.com/andymai/gridfinity-layout-tool/issues/4294)) ([41342d6](https://github.com/andymai/gridfinity-layout-tool/commit/41342d6f089b24e3ad77deb6b433437d2f0a2c19))
* **webgl:** route a context that broke after the probe to the WebGL fallback ([#4289](https://github.com/andymai/gridfinity-layout-tool/issues/4289)) ([6240ada](https://github.com/andymai/gridfinity-layout-tool/commit/6240adadf68d0592b6f3a7901e9ddf929d967b9c))

## [4.492.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.491.2...gridfinity-layout-tool-v4.492.0) (2026-09-15)


### Features

* **seo:** add crawlable About Gridfinity copy to the sidebar and mobile strip ([#4281](https://github.com/andymai/gridfinity-layout-tool/issues/4281)) ([38c8750](https://github.com/andymai/gridfinity-layout-tool/commit/38c87508e9f86e51d956b275c507d36aacb0fdf1))

## [4.491.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.491.1...gridfinity-layout-tool-v4.491.2) (2026-09-15)


### Bug Fixes

* **bin-designer:** stop the shape grid clipping cells in half-grid mode ([#4276](https://github.com/andymai/gridfinity-layout-tool/issues/4276)) ([c59bd02](https://github.com/andymai/gridfinity-layout-tool/commit/c59bd02df67145f94517e5da4a50123bdc2cd701))
* **scan:** reload prompt instead of a blank page when the scan chunk fails to load ([#4278](https://github.com/andymai/gridfinity-layout-tool/issues/4278)) ([b61af7c](https://github.com/andymai/gridfinity-layout-tool/commit/b61af7caa4bcc6d509b81f06dfa4e798ce15e89c))

## [4.491.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.491.0...gridfinity-layout-tool-v4.491.1) (2026-09-14)


### Bug Fixes

* **analytics:** drop benign bridge cancellations from error tracking ([#4273](https://github.com/andymai/gridfinity-layout-tool/issues/4273)) ([c3bd568](https://github.com/andymai/gridfinity-layout-tool/commit/c3bd568b4e82cc12d19e07888661a6341467f347))
* **deps:** guard three-stdlib OrbitControls against a missing touch pointer ([#4274](https://github.com/andymai/gridfinity-layout-tool/issues/4274)) ([40bacb4](https://github.com/andymai/gridfinity-layout-tool/commit/40bacb43a9b1dd618dc36725fc33d8fd846ec47d))
* **lid:** flatten stackable-grid top so every divider sits at socket height ([#4272](https://github.com/andymai/gridfinity-layout-tool/issues/4272)) ([a1c2709](https://github.com/andymai/gridfinity-layout-tool/commit/a1c270902f91a0778597779ea232f4158e47abc0))

## [4.491.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.490.5...gridfinity-layout-tool-v4.491.0) (2026-09-14)


### Features

* **scan:** let the outline scanner accept an existing photo ([#4257](https://github.com/andymai/gridfinity-layout-tool/issues/4257)) ([db2d97a](https://github.com/andymai/gridfinity-layout-tool/commit/db2d97ad428636a709f22297fd2168a3207cd435))


### Bug Fixes

* **generation:** relieve the stack-grid T-junction nub on framed lids ([#4234](https://github.com/andymai/gridfinity-layout-tool/issues/4234)) ([#4255](https://github.com/andymai/gridfinity-layout-tool/issues/4255)) ([5effca5](https://github.com/andymai/gridfinity-layout-tool/commit/5effca5e0c07fce24a205eb5aefbfe0fa626e6f5))
* **generation:** stop split export from failing on wall-cutout pieces ([#4256](https://github.com/andymai/gridfinity-layout-tool/issues/4256)) ([cbda360](https://github.com/andymai/gridfinity-layout-tool/commit/cbda360a12a4faaa4ed8e4756660d84065dc3368))
* **print-export:** route bin-list copy through copyToClipboard ([#4253](https://github.com/andymai/gridfinity-layout-tool/issues/4253)) ([770d1aa](https://github.com/andymai/gridfinity-layout-tool/commit/770d1aad317d70486262430da02695a514cfcc17))

## [4.490.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.490.4...gridfinity-layout-tool-v4.490.5) (2026-09-14)


### Bug Fixes

* **generation:** correct bin base socket to the 4.75mm Gridfinity profile ([#4251](https://github.com/andymai/gridfinity-layout-tool/issues/4251)) ([16d2690](https://github.com/andymai/gridfinity-layout-tool/commit/16d2690d0874116565c04242c204c806cdfaeabf))

## [4.490.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.490.3...gridfinity-layout-tool-v4.490.4) (2026-09-13)


### Bug Fixes

* **generation:** clip finger scoops to the tapered wall ([#4242](https://github.com/andymai/gridfinity-layout-tool/issues/4242)) ([491c4fa](https://github.com/andymai/gridfinity-layout-tool/commit/491c4fae9803bbb944c143780c920aba55cfca40))

## [4.490.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.490.2...gridfinity-layout-tool-v4.490.3) (2026-09-13)


### Bug Fixes

* **generation:** clip finger scoops to the tapered wall ([#4242](https://github.com/andymai/gridfinity-layout-tool/issues/4242)) ([08fa995](https://github.com/andymai/gridfinity-layout-tool/commit/08fa99593acc70aed735eafaffa4c0439433cb4c))
* hook the snap-fit lid's click rail under the stacking lip ([#4237](https://github.com/andymai/gridfinity-layout-tool/issues/4237)) ([c7f6c89](https://github.com/andymai/gridfinity-layout-tool/commit/c7f6c89c8cef0ce192487a35412c76e4e354008f))

## [4.490.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.490.1...gridfinity-layout-tool-v4.490.2) (2026-09-13)


### Bug Fixes

* level the proud nub at stack-grid cross junctions ([#4234](https://github.com/andymai/gridfinity-layout-tool/issues/4234)) ([#4239](https://github.com/andymai/gridfinity-layout-tool/issues/4239)) ([d50ac79](https://github.com/andymai/gridfinity-layout-tool/commit/d50ac794b1bf43e6fc132fdd404a0ca10591f9ff))

## [4.490.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.490.0...gridfinity-layout-tool-v4.490.1) (2026-09-12)


### Bug Fixes

* clear the plug on a snap-fit lid so the rail is not fighting a press fit ([#4235](https://github.com/andymai/gridfinity-layout-tool/issues/4235)) ([2c7827d](https://github.com/andymai/gridfinity-layout-tool/commit/2c7827d70debfdff9dcba113a8c187cb28cc6b99))

## [4.490.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.489.2...gridfinity-layout-tool-v4.490.0) (2026-09-12)


### Features

* export cutouts as an editable SVG ([#4231](https://github.com/andymai/gridfinity-layout-tool/issues/4231)) ([93afb6c](https://github.com/andymai/gridfinity-layout-tool/commit/93afb6ce35d3a280a61db5e0975db585f2f55617))
* set wall cutout height in absolute mm, not just percent ([#4229](https://github.com/andymai/gridfinity-layout-tool/issues/4229)) ([0f84ccf](https://github.com/andymai/gridfinity-layout-tool/commit/0f84ccf68bdf2a368de7ac08ec47cb3a028c12db))

## [4.489.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.489.1...gridfinity-layout-tool-v4.489.2) (2026-09-11)


### Bug Fixes

* finger catch lip height is now flush when stacking lip is disabled ([#4221](https://github.com/andymai/gridfinity-layout-tool/issues/4221)) ([dd3fb71](https://github.com/andymai/gridfinity-layout-tool/commit/dd3fb7164ab461db0b3ce91207d9d835a9b87e0a))
* **test:** probe the click rail on its own spine ([#4226](https://github.com/andymai/gridfinity-layout-tool/issues/4226)) ([7403b58](https://github.com/andymai/gridfinity-layout-tool/commit/7403b581c8b455f77e6a0f8392babc2868dd0080))

## [4.489.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.489.0...gridfinity-layout-tool-v4.489.1) (2026-09-11)


### Bug Fixes

* build bins and lids at grid pitches below 6.5mm ([#4219](https://github.com/andymai/gridfinity-layout-tool/issues/4219)) ([8902951](https://github.com/andymai/gridfinity-layout-tool/commit/8902951e70f0e6e90e04780bb685faf837bc12bf))

## [4.489.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.488.2...gridfinity-layout-tool-v4.489.0) (2026-09-10)


### Features

* **i18n:** add Georgian locale ([#4205](https://github.com/andymai/gridfinity-layout-tool/issues/4205)) ([2fab1e6](https://github.com/andymai/gridfinity-layout-tool/commit/2fab1e6b65dd02c2abaec052296c69f2854f050f)), closes [#4106](https://github.com/andymai/gridfinity-layout-tool/issues/4106)


### Bug Fixes

* clamp anchored overflow menus to the viewport ([#4210](https://github.com/andymai/gridfinity-layout-tool/issues/4210)) ([9ccf7f0](https://github.com/andymai/gridfinity-layout-tool/commit/9ccf7f024adcc41f901fb590393ea23d5b65e08f)), closes [#4209](https://github.com/andymai/gridfinity-layout-tool/issues/4209)
* clear an exact-tangency sliver in the lid's stack grid ([#4217](https://github.com/andymai/gridfinity-layout-tool/issues/4217)) ([41885e4](https://github.com/andymai/gridfinity-layout-tool/commit/41885e458acc84199b738e9ccdd3ed6cb3b52d1d))
* give the click rail a real catch under the stacking lip ([#4213](https://github.com/andymai/gridfinity-layout-tool/issues/4213)) ([f4bee3a](https://github.com/andymai/gridfinity-layout-tool/commit/f4bee3ab9171b21882ad01566f84bce18aa80e36))
* reach the hinge trim cut to the wall's corners, not just the run ([#4211](https://github.com/andymai/gridfinity-layout-tool/issues/4211)) ([3dc39b8](https://github.com/andymai/gridfinity-layout-tool/commit/3dc39b84c6c1575a584949ab6d776159756e4b80))

## [4.488.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.488.1...gridfinity-layout-tool-v4.488.2) (2026-09-10)


### Bug Fixes

* **migration:** guard migrateWalls against non-object input and correct a docblock ([#4197](https://github.com/andymai/gridfinity-layout-tool/issues/4197)) ([bf6abb7](https://github.com/andymai/gridfinity-layout-tool/commit/bf6abb777cae533e78091be2a2b65a67ba67203f))

## [4.488.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.488.0...gridfinity-layout-tool-v4.488.1) (2026-09-10)


### Bug Fixes

* **import:** keep drag state over child nodes and accept upper-case .JSON ([#4180](https://github.com/andymai/gridfinity-layout-tool/issues/4180)) ([d7919ab](https://github.com/andymai/gridfinity-layout-tool/commit/d7919ab25b3b54152e7b5d51b1c87d07ba3dbc89))

## [4.488.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.487.1...gridfinity-layout-tool-v4.488.0) (2026-09-09)


### Features

* **bins:** add a Nesting body with a bed-supported floor ([#4159](https://github.com/andymai/gridfinity-layout-tool/issues/4159)) ([c2aabe5](https://github.com/andymai/gridfinity-layout-tool/commit/c2aabe59d6c92479eaee628a6560f803f0810737))
* **bins:** add a strut width control for stamped wall patterns ([#4161](https://github.com/andymai/gridfinity-layout-tool/issues/4161)) ([da94bba](https://github.com/andymai/gridfinity-layout-tool/commit/da94bba94ec5832c50edc0baf1bf4103a53d62f5)), closes [#4160](https://github.com/andymai/gridfinity-layout-tool/issues/4160)
* **bins:** raise a compartment's floor on its own slab ([#4163](https://github.com/andymai/gridfinity-layout-tool/issues/4163)) ([799142d](https://github.com/andymai/gridfinity-layout-tool/commit/799142de376c0b1bca3ba87c06fe45d3eeafb0fa)), closes [#4152](https://github.com/andymai/gridfinity-layout-tool/issues/4152)
* **bins:** vertical label slots in the outer walls ([#4164](https://github.com/andymai/gridfinity-layout-tool/issues/4164)) ([78830e2](https://github.com/andymai/gridfinity-layout-tool/commit/78830e236fea3b657a1271dee730b6d1b9262c49))
* **layouts:** nested folders in the layout library, synced ([#4166](https://github.com/andymai/gridfinity-layout-tool/issues/4166)) ([8a19a80](https://github.com/andymai/gridfinity-layout-tool/commit/8a19a80c7a4fe27ef77d3c87573ffe8079140dea))
* **lid:** add a finger catch pull to the sliding lid ([#4162](https://github.com/andymai/gridfinity-layout-tool/issues/4162)) ([15862a1](https://github.com/andymai/gridfinity-layout-tool/commit/15862a1205bdfabd6702e750d627ce4655870403)), closes [#4157](https://github.com/andymai/gridfinity-layout-tool/issues/4157)


### Bug Fixes

* **spacemouse:** apply the driver's pose as given instead of second-guessing it ([#4167](https://github.com/andymai/gridfinity-layout-tool/issues/4167)) ([6a2ad24](https://github.com/andymai/gridfinity-layout-tool/commit/6a2ad2440ae0b66ba21810fed3ba639c1ea4cd2e))

## [4.487.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.487.0...gridfinity-layout-tool-v4.487.1) (2026-09-09)


### Bug Fixes

* **bins:** carry a slotted bin's divider pocket through the stacking lip ([#4153](https://github.com/andymai/gridfinity-layout-tool/issues/4153)) ([4f72793](https://github.com/andymai/gridfinity-layout-tool/commit/4f7279346bdf0d64f924867f87e0e5f5108a1fcf)), closes [#4148](https://github.com/andymai/gridfinity-layout-tool/issues/4148)
* **lid:** keep the stacking lip's angled support on a relieved bin ([#4151](https://github.com/andymai/gridfinity-layout-tool/issues/4151)) ([0e299f6](https://github.com/andymai/gridfinity-layout-tool/commit/0e299f6dd6fb505d3a1d237d766f152fb56619dc)), closes [#4146](https://github.com/andymai/gridfinity-layout-tool/issues/4146)
* **pwa:** survive a service-worker rejection that is not an Error ([#4154](https://github.com/andymai/gridfinity-layout-tool/issues/4154)) ([a616b34](https://github.com/andymai/gridfinity-layout-tool/commit/a616b343699937af47ee69ee62e96c866078a589)), closes [#4145](https://github.com/andymai/gridfinity-layout-tool/issues/4145)
* **spacemouse:** keep the model in frame when the puck pans away from it ([#4156](https://github.com/andymai/gridfinity-layout-tool/issues/4156)) ([dda64cb](https://github.com/andymai/gridfinity-layout-tool/commit/dda64cb7e8cdf68603f3f3df00884be455c79f38)), closes [#4041](https://github.com/andymai/gridfinity-layout-tool/issues/4041)
* **spacemouse:** stop reading a fast horizontal spin as a pole crossing ([#4155](https://github.com/andymai/gridfinity-layout-tool/issues/4155)) ([92963e3](https://github.com/andymai/gridfinity-layout-tool/commit/92963e351b5dbbb58851b733d77ba941bcf2de0f)), closes [#4041](https://github.com/andymai/gridfinity-layout-tool/issues/4041)

## [4.487.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.486.0...gridfinity-layout-tool-v4.487.0) (2026-09-08)


### Features

* **baseplate:** edit X and Y grid units from the baseplate panel ([#4143](https://github.com/andymai/gridfinity-layout-tool/issues/4143)) ([557b799](https://github.com/andymai/gridfinity-layout-tool/commit/557b7994664216894d8dacb252f33d31d186947d))

## [4.486.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.485.3...gridfinity-layout-tool-v4.486.0) (2026-09-07)


### Features

* **bins:** offer a rounded or chamfered stacking lip peak ([#4133](https://github.com/andymai/gridfinity-layout-tool/issues/4133)) ([abe04df](https://github.com/andymai/gridfinity-layout-tool/commit/abe04df6474ccb143971147ad7584f8533fefabd))
* **bins:** put finger scoops on more than one wall ([#4134](https://github.com/andymai/gridfinity-layout-tool/issues/4134)) ([012867d](https://github.com/andymai/gridfinity-layout-tool/commit/012867d38906ea170ae2e5973fb6971847809429)), closes [#4123](https://github.com/andymai/gridfinity-layout-tool/issues/4123)
* **lid:** raise the floor plate ceiling to 10mm ([#4132](https://github.com/andymai/gridfinity-layout-tool/issues/4132)) ([62645ab](https://github.com/andymai/gridfinity-layout-tool/commit/62645ab9daf850cc79a5b677847be2f69437d0c5))


### Bug Fixes

* **lid:** keep a magnetic lid flush with the bin it caps ([#4130](https://github.com/andymai/gridfinity-layout-tool/issues/4130)) ([4c30b5a](https://github.com/andymai/gridfinity-layout-tool/commit/4c30b5af2ca451482508912aab0d4757e46a5287)), closes [#4118](https://github.com/andymai/gridfinity-layout-tool/issues/4118)
* **ui:** fill the panel width with the bin dimension steppers ([#4137](https://github.com/andymai/gridfinity-layout-tool/issues/4137)) ([6231da7](https://github.com/andymai/gridfinity-layout-tool/commit/6231da7d01293f9652cb07e6ff4e1de1f370abbe))

## [4.485.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.485.2...gridfinity-layout-tool-v4.485.3) (2026-09-06)


### Bug Fixes

* **designer:** keep the cut editor reachable under an underside lightweight floor ([#4125](https://github.com/andymai/gridfinity-layout-tool/issues/4125)) ([bdfd3dd](https://github.com/andymai/gridfinity-layout-tool/commit/bdfd3dd5ba71af92ad5c900384bb04a4f0159c58))
* **generation:** give a lipped bin its full Gridfinity height ([#4126](https://github.com/andymai/gridfinity-layout-tool/issues/4126)) ([207f643](https://github.com/andymai/gridfinity-layout-tool/commit/207f6436984f6fb81b8e459f961894199ac673be))

## [4.485.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.485.1...gridfinity-layout-tool-v4.485.2) (2026-09-05)


### Bug Fixes

* **designer:** reject a fractional compartment grid instead of crashing ([#4116](https://github.com/andymai/gridfinity-layout-tool/issues/4116)) ([ed74186](https://github.com/andymai/gridfinity-layout-tool/commit/ed74186531d3e05c599d35627ff16864a7da39a1))
* **feet:** offer pin diameters on both sides of the hole ([#4117](https://github.com/andymai/gridfinity-layout-tool/issues/4117)) ([35402e9](https://github.com/andymai/gridfinity-layout-tool/commit/35402e9d38e4e6be7426dba8362595ed35375b2c))

## [4.485.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.485.0...gridfinity-layout-tool-v4.485.1) (2026-09-05)


### Bug Fixes

* **bins:** cut a divider's wall cutout from the divider's own top ([#4111](https://github.com/andymai/gridfinity-layout-tool/issues/4111)) ([76c16da](https://github.com/andymai/gridfinity-layout-tool/commit/76c16da94aedfc6c11890a188aca0af03e766fe2))
* **feet:** print the pin at its stated diameter and keep the mating face flat ([#4112](https://github.com/andymai/gridfinity-layout-tool/issues/4112)) ([db4cffc](https://github.com/andymai/gridfinity-layout-tool/commit/db4cffcc46c9624e167ca5471e0519e057015ef3))
* **labels:** draw the lock washer as a split ring ([#4113](https://github.com/andymai/gridfinity-layout-tool/issues/4113)) ([7e8fd7e](https://github.com/andymai/gridfinity-layout-tool/commit/7e8fd7eca7c3a7367148fcd69dd7fc3375d9b5b0))
* **labels:** honour both SVG arc flags when importing an icon outline ([#4110](https://github.com/andymai/gridfinity-layout-tool/issues/4110)) ([6188af8](https://github.com/andymai/gridfinity-layout-tool/commit/6188af89fc0913934d147b89d29ad250684cf9e3))

## [4.485.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.484.0...gridfinity-layout-tool-v4.485.0) (2026-09-04)


### Features

* **labels:** add a kitchen label-icon group and a screwdriver bit ([#4103](https://github.com/andymai/gridfinity-layout-tool/issues/4103)) ([76fc6f5](https://github.com/andymai/gridfinity-layout-tool/commit/76fc6f5a19d676e5c4e07134101abe4f96bced3e))


### Bug Fixes

* **spacemouse:** stall the puck at the pole and keep the model in frame ([#4105](https://github.com/andymai/gridfinity-layout-tool/issues/4105)) ([dbe737d](https://github.com/andymai/gridfinity-layout-tool/commit/dbe737d34df88c29eec8f2e745a430fd9de73b54))

## [4.484.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.483.3...gridfinity-layout-tool-v4.484.0) (2026-09-04)


### Features

* **docker:** publish a self-hosting image to GHCR ([#4092](https://github.com/andymai/gridfinity-layout-tool/issues/4092)) ([7301c2c](https://github.com/andymai/gridfinity-layout-tool/commit/7301c2c7b57504f70018c8c8dca8cd30d51ca974))


### Bug Fixes

* **bin-designer:** generate ids through the guarded helper outside secure contexts ([#4098](https://github.com/andymai/gridfinity-layout-tool/issues/4098)) ([b4db158](https://github.com/andymai/gridfinity-layout-tool/commit/b4db1584c49c26e615cf3c2cf3e65fd7572144fd))

## [4.483.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.483.2...gridfinity-layout-tool-v4.483.3) (2026-09-04)


### Bug Fixes

* **generation:** replace a crashed kernel instead of retrying on it ([#4090](https://github.com/andymai/gridfinity-layout-tool/issues/4090)) ([4019ae4](https://github.com/andymai/gridfinity-layout-tool/commit/4019ae41a0645155998f97c0fcae7de89ff2dd67))

## [4.483.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.483.1...gridfinity-layout-tool-v4.483.2) (2026-09-03)


### Bug Fixes

* **baseplate:** keep corner rounding under vertical stacking ([#4082](https://github.com/andymai/gridfinity-layout-tool/issues/4082)) ([2bd0bc8](https://github.com/andymai/gridfinity-layout-tool/commit/2bd0bc84f1d907a2fbdf7dba1e7e1e4eed6655fc))
* **bin-designer:** price scoop ramps as the material they add ([#4086](https://github.com/andymai/gridfinity-layout-tool/issues/4086)) ([e2740eb](https://github.com/andymai/gridfinity-layout-tool/commit/e2740ebb8740f4e4c5aa3916be01a738f9bc16c7))
* **generation:** grow mesh cutouts in 3D and bevel their real opening ([#4083](https://github.com/andymai/gridfinity-layout-tool/issues/4083)) ([8a7ad65](https://github.com/andymai/gridfinity-layout-tool/commit/8a7ad65fab71821553b3f5fc8dd808ea1351df7c)), closes [#4079](https://github.com/andymai/gridfinity-layout-tool/issues/4079) [#4080](https://github.com/andymai/gridfinity-layout-tool/issues/4080)
* **spacemouse:** answer every driver read even when an accessor throws ([#4087](https://github.com/andymai/gridfinity-layout-tool/issues/4087)) ([c9a74da](https://github.com/andymai/gridfinity-layout-tool/commit/c9a74da7ed19c853dc41e2e38a7d7b267b0d19f2))

## [4.483.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.483.0...gridfinity-layout-tool-v4.483.1) (2026-09-02)


### Bug Fixes

* **generation:** seat slotted dividers on the real floor and groove it ([#4076](https://github.com/andymai/gridfinity-layout-tool/issues/4076)) ([42b1da6](https://github.com/andymai/gridfinity-layout-tool/commit/42b1da68aa97b528777465e954b26a38dccb69b8))
* **generation:** union additive features and stand the scoop on the floor ([#4077](https://github.com/andymai/gridfinity-layout-tool/issues/4077)) ([cc85055](https://github.com/andymai/gridfinity-layout-tool/commit/cc8505561dcd5ba4157b522c6fddc88ead4ccfec))

## [4.483.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.482.4...gridfinity-layout-tool-v4.483.0) (2026-09-01)


### Features

* **spacemouse:** driver-native navigation via the 3Dconnexion NL-Proxy ([#4072](https://github.com/andymai/gridfinity-layout-tool/issues/4072)) ([c5045f5](https://github.com/andymai/gridfinity-layout-tool/commit/c5045f52affc51dddd1772d7f4ac1b07178419c9))


### Bug Fixes

* **spacemouse:** raise navigation speed and tuning headroom ([#4071](https://github.com/andymai/gridfinity-layout-tool/issues/4071)) ([14fea7b](https://github.com/andymai/gridfinity-layout-tool/commit/14fea7b0131128035bd2f8fb4c9c77ec5bc40d8b))

## [4.482.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.482.3...gridfinity-layout-tool-v4.482.4) (2026-09-01)


### Bug Fixes

* **spacemouse:** claim the puck for the example-preview dialog ([#4065](https://github.com/andymai/gridfinity-layout-tool/issues/4065)) ([364da16](https://github.com/andymai/gridfinity-layout-tool/commit/364da1642767b895a6cb68b4b1486b26792434b1)), closes [#4041](https://github.com/andymai/gridfinity-layout-tool/issues/4041)

## [4.482.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.482.2...gridfinity-layout-tool-v4.482.3) (2026-08-31)


### Bug Fixes

* **bin-designer:** force the draft after a slow exact build ([#4059](https://github.com/andymai/gridfinity-layout-tool/issues/4059)) ([b802b01](https://github.com/andymai/gridfinity-layout-tool/commit/b802b01af09b4a497a81c7edb792d4b57da8c279))
* **bin-designer:** show the attribution footer in the scroll view ([#4054](https://github.com/andymai/gridfinity-layout-tool/issues/4054)) ([1af8970](https://github.com/andymai/gridfinity-layout-tool/commit/1af8970b40f4f801412ce9367c65e68ef8375fd5))
* **spacemouse:** ignore a backgrounded window, stop driving covered canvases ([#4057](https://github.com/andymai/gridfinity-layout-tool/issues/4057)) ([9e22796](https://github.com/andymai/gridfinity-layout-tool/commit/9e22796246dc438633d58fed62f990422a224f59)), closes [#4041](https://github.com/andymai/gridfinity-layout-tool/issues/4041)
* **spacemouse:** pan and zoom follow the puck the way CAD apps do ([#4055](https://github.com/andymai/gridfinity-layout-tool/issues/4055)) ([ed0c2d9](https://github.com/andymai/gridfinity-layout-tool/commit/ed0c2d93162a396d25a88c098037a5c431096fee)), closes [#4041](https://github.com/andymai/gridfinity-layout-tool/issues/4041)


### Performance

* **bin-designer:** adapt the preview timeout to device speed, draft-only over the ceiling ([#4062](https://github.com/andymai/gridfinity-layout-tool/issues/4062)) ([45dd4f5](https://github.com/andymai/gridfinity-layout-tool/commit/45dd4f5d0b42d514994a56d31128578a0a1a3ed5))
* **bin-designer:** fire cheap exact generations without the debounce ([#4058](https://github.com/andymai/gridfinity-layout-tool/issues/4058)) ([0c347b8](https://github.com/andymai/gridfinity-layout-tool/commit/0c347b8c0cf211ad577a8e90a354f020f3595a25))
* **generation:** let floor-pattern bins resume the post-boolean body ([#4061](https://github.com/andymai/gridfinity-layout-tool/issues/4061)) ([b2bacd7](https://github.com/andymai/gridfinity-layout-tool/commit/b2bacd7902b3b8b1df96527638a96550564943b7))
* **generation:** let kumiko and divider bins resume the post-boolean body ([#4060](https://github.com/andymai/gridfinity-layout-tool/issues/4060)) ([6861716](https://github.com/andymai/gridfinity-layout-tool/commit/6861716fe2698864839d88b39c7846dd6a693bef))

## [4.482.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.482.1...gridfinity-layout-tool-v4.482.2) (2026-08-31)


### Bug Fixes

* **bin-designer:** don't crash new-design when the start button forwards its event ([#4047](https://github.com/andymai/gridfinity-layout-tool/issues/4047)) ([0dd106b](https://github.com/andymai/gridfinity-layout-tool/commit/0dd106bc46d80d214008124d5081da41b4e59f07)), closes [#4032](https://github.com/andymai/gridfinity-layout-tool/issues/4032)
* **bin-designer:** inline the view toggle into the search row ([#4052](https://github.com/andymai/gridfinity-layout-tool/issues/4052)) ([835dda0](https://github.com/andymai/gridfinity-layout-tool/commit/835dda0b8a00388ce6aa2da6c2dd9b7db7471af3))
* **generation:** engrave labels on imported-STL (mesh) cutouts ([#4043](https://github.com/andymai/gridfinity-layout-tool/issues/4043)) ([7db3068](https://github.com/andymai/gridfinity-layout-tool/commit/7db30689411c292fbe3a65e1921dc43a339dca8d))
* **generation:** scoop no longer pokes through the outer wall corner ([#4035](https://github.com/andymai/gridfinity-layout-tool/issues/4035)) ([07d2ec1](https://github.com/andymai/gridfinity-layout-tool/commit/07d2ec1f4bf900c8c101a47383846ba16703a23b))
* **shell:** make the settings cog available on every view ([#4049](https://github.com/andymai/gridfinity-layout-tool/issues/4049)) ([4b54508](https://github.com/andymai/gridfinity-layout-tool/commit/4b54508974bea699c87b2f926b2c8914e318b9fe))
* **spacemouse:** correct pan/zoom axis roles and left-right direction ([#4048](https://github.com/andymai/gridfinity-layout-tool/issues/4048)) ([381cc12](https://github.com/andymai/gridfinity-layout-tool/commit/381cc1281f239be0ab5f18b779fff39c569f7fa4)), closes [#4041](https://github.com/andymai/gridfinity-layout-tool/issues/4041)

## [4.482.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.482.0...gridfinity-layout-tool-v4.482.1) (2026-08-31)


### Bug Fixes

* **generation:** retain slotted dividers with a tab neck relief ([#4028](https://github.com/andymai/gridfinity-layout-tool/issues/4028)) ([8c4eade](https://github.com/andymai/gridfinity-layout-tool/commit/8c4eade78e1084e3f4c1bf0735d218b0ac148cb5))

## [4.482.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.481.0...gridfinity-layout-tool-v4.482.0) (2026-08-31)


### Features

* **bin-designer:** add a searchable control finder to the parameter panel ([#4023](https://github.com/andymai/gridfinity-layout-tool/issues/4023)) ([d0a78ae](https://github.com/andymai/gridfinity-layout-tool/commit/d0a78ae370269ed035f9374ea4916aba569a8268))
* **bin-designer:** finer, Algolia-style search over designer sub-options ([#4024](https://github.com/andymai/gridfinity-layout-tool/issues/4024)) ([a88af19](https://github.com/andymai/gridfinity-layout-tool/commit/a88af19e806fe0da664537657c4ff0a2441702f8))

## [4.481.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.480.1...gridfinity-layout-tool-v4.481.0) (2026-08-30)


### Features

* **bin-designer:** default the parameter panel to a single top-to-bottom scroll ([#4020](https://github.com/andymai/gridfinity-layout-tool/issues/4020)) ([9fc7575](https://github.com/andymai/gridfinity-layout-tool/commit/9fc7575a9c0809bde305bf918d0e6410132620fe))
* **spacemouse:** add 3Dconnexion SpaceMouse navigation behind a labs flag ([#4018](https://github.com/andymai/gridfinity-layout-tool/issues/4018)) ([ab77d91](https://github.com/andymai/gridfinity-layout-tool/commit/ab77d912c0a7a4e2287ee520cb20103d603e9768)), closes [#4012](https://github.com/andymai/gridfinity-layout-tool/issues/4012)


### Bug Fixes

* **bin-designer:** keep a compound angled + leaned divider's foot on its run ([#4016](https://github.com/andymai/gridfinity-layout-tool/issues/4016)) ([39f7580](https://github.com/andymai/gridfinity-layout-tool/commit/39f758002f45f555062a31ac9735932ea305ca3e))
* **bin-designer:** weld finger-scoop faces into the walls so a flat-base export has no gap ([#4014](https://github.com/andymai/gridfinity-layout-tool/issues/4014)) ([4ef2dbe](https://github.com/andymai/gridfinity-layout-tool/commit/4ef2dbe8bb151f704d6e1916abf20b3e78c38707))
* **community:** handle a session-check network failure in update-mode prefill ([#4019](https://github.com/andymai/gridfinity-layout-tool/issues/4019)) ([e2c7b6a](https://github.com/andymai/gridfinity-layout-tool/commit/e2c7b6ae3db55c2ab9034d1004f9d9ea54f169c6))

## [4.480.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.480.0...gridfinity-layout-tool-v4.480.1) (2026-08-30)


### Bug Fixes

* **pwa:** let a stale-bundle crash reload onto the current build ([#4008](https://github.com/andymai/gridfinity-layout-tool/issues/4008)) ([79561f3](https://github.com/andymai/gridfinity-layout-tool/commit/79561f32e63d7d73d5a15a3a419933b108458ea9))

## [4.480.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.479.0...gridfinity-layout-tool-v4.480.0) (2026-08-29)


### Features

* **bin-designer:** fold explainers behind info dots, curate labels and Print ([#4000](https://github.com/andymai/gridfinity-layout-tool/issues/4000)) ([db4994d](https://github.com/andymai/gridfinity-layout-tool/commit/db4994d2dc3a3ead1549fa1665bb4e7c1dfe2269))
* **bin-designer:** give the Style page a section spine ([#3998](https://github.com/andymai/gridfinity-layout-tool/issues/3998)) ([b4c02b7](https://github.com/andymai/gridfinity-layout-tool/commit/b4c02b7948e6a26879726515bc502b8054088407))
* **bin-designer:** one control idiom across the Features and Shape pages ([#3999](https://github.com/andymai/gridfinity-layout-tool/issues/3999)) ([4b039b8](https://github.com/andymai/gridfinity-layout-tool/commit/4b039b82f4ffab94591fbec32eb5119cfd708172))
* **bin-designer:** redesign the Typography section ([#3997](https://github.com/andymai/gridfinity-layout-tool/issues/3997)) ([b0e2a80](https://github.com/andymai/gridfinity-layout-tool/commit/b0e2a80512da85617733d3794478d0e8b26f1006))
* **bin-designer:** selection model groundwork (B4) ([#4002](https://github.com/andymai/gridfinity-layout-tool/issues/4002)) ([5a8a0d8](https://github.com/andymai/gridfinity-layout-tool/commit/5a8a0d8d13add3b42f4044177c2d2e09356cd935))
* **bin-designer:** shared joint primitives, SegmentGrid hardening, Workshop button move ([#4001](https://github.com/andymai/gridfinity-layout-tool/issues/4001)) ([ae0e12c](https://github.com/andymai/gridfinity-layout-tool/commit/ae0e12cb677f61828fc02350be4d8722fbf9bd84))


### Bug Fixes

* **baseplate:** stop params migration dropping splitOverride, screwHoles, fractional edges ([#4004](https://github.com/andymai/gridfinity-layout-tool/issues/4004)) ([13f192a](https://github.com/andymai/gridfinity-layout-tool/commit/13f192a90b4f2c6ad83f9e34f76eebb131a1cc19)), closes [#3994](https://github.com/andymai/gridfinity-layout-tool/issues/3994)
* **bin-designer:** copy sweep for designer panel strings ([#3996](https://github.com/andymai/gridfinity-layout-tool/issues/3996)) ([d6f2cfe](https://github.com/andymai/gridfinity-layout-tool/commit/d6f2cfe1b2c9ca08590be42cfeece1c7b3a73fb6))
* **bin-designer:** panel audit bug sweep ([#3995](https://github.com/andymai/gridfinity-layout-tool/issues/3995)) ([6a1e423](https://github.com/andymai/gridfinity-layout-tool/commit/6a1e4234249cab4ac4f96a8718d4830816162a6e))
* **design-system:** pin Stepper input width so intrinsic size can't hide the + button ([#4005](https://github.com/andymai/gridfinity-layout-tool/issues/4005)) ([6bbd364](https://github.com/andymai/gridfinity-layout-tool/commit/6bbd36429030d5860f177f88261b0684171b941b)), closes [#3963](https://github.com/andymai/gridfinity-layout-tool/issues/3963)
* **print-export:** merge mismatched palettes in multi-object 3MF export ([#3992](https://github.com/andymai/gridfinity-layout-tool/issues/3992)) ([d86c8d5](https://github.com/andymai/gridfinity-layout-tool/commit/d86c8d542e99aa7ff89a4455ef413f455a6346bf))

## [4.479.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.478.4...gridfinity-layout-tool-v4.479.0) (2026-08-29)


### Features

* **bin-designer:** give the Shape, Features and Style pages their true shape ([#3984](https://github.com/andymai/gridfinity-layout-tool/issues/3984)) ([184d256](https://github.com/andymai/gridfinity-layout-tool/commit/184d25608eb9c3f5bdba2bcb9d9790de1b4854d0))
* **bin-designer:** jump-link dependencies, category dots, always-on print fit ([#3986](https://github.com/andymai/gridfinity-layout-tool/issues/3986)) ([6119413](https://github.com/andymai/gridfinity-layout-tool/commit/6119413eca248e1cf20c03a3f90108bcc5e2f44e))
* **bin-designer:** replace the accordion panel with a category rail shell ([#3983](https://github.com/andymai/gridfinity-layout-tool/issues/3983)) ([2e7a4af](https://github.com/andymai/gridfinity-layout-tool/commit/2e7a4afedfc359a8914c7e75426aaf64c2ec2e22))
* **bin-designer:** unify the panel's disclosure idioms behind MoreDisclosure ([#3985](https://github.com/andymai/gridfinity-layout-tool/issues/3985)) ([6019309](https://github.com/andymai/gridfinity-layout-tool/commit/60193099052907bc8cc2b40d9d2dd3c661ad582c))
* **design-system:** add SidePanel, iconRail tabs, and SearchInput ([#3981](https://github.com/andymai/gridfinity-layout-tool/issues/3981)) ([d1465ab](https://github.com/andymai/gridfinity-layout-tool/commit/d1465ab387c28fdee670dd7d69f5adf81f836225))
* **design-system:** add the shortcut hint pattern and motion recipes ([#3982](https://github.com/andymai/gridfinity-layout-tool/issues/3982)) ([4aa95a5](https://github.com/andymai/gridfinity-layout-tool/commit/4aa95a55981fa40ee5fef7bc2f41088bd930e067))
* **design-system:** adopt the type ramp and retire ad-hoc text sizes ([#3977](https://github.com/andymai/gridfinity-layout-tool/issues/3977)) ([409f868](https://github.com/andymai/gridfinity-layout-tool/commit/409f86853179e05f128152e53826c78c5c9109eb))
* **design-system:** promote CompactNumberInput to NumberField with expressions ([#3979](https://github.com/andymai/gridfinity-layout-tool/issues/3979)) ([bcf2374](https://github.com/andymai/gridfinity-layout-tool/commit/bcf23740053f9f6b99cb008c68ad0c484772e259))
* **design-system:** swap to Inter variable font and add role-based type ramp ([#3976](https://github.com/andymai/gridfinity-layout-tool/issues/3976)) ([94e0114](https://github.com/andymai/gridfinity-layout-tool/commit/94e01144bb2b479d1df797e5322bfa767f5e6ef5))
* **design-system:** theme-aware elevation, radius, motion, and control tokens ([#3978](https://github.com/andymai/gridfinity-layout-tool/issues/3978)) ([4e07020](https://github.com/andymai/gridfinity-layout-tool/commit/4e070204690640af1f7f8bcd4fb2413877657350))


### Bug Fixes

* **three-preview:** guard main-thread troika SDF on missing WebGL extension ([#3973](https://github.com/andymai/gridfinity-layout-tool/issues/3973)) ([edf82e0](https://github.com/andymai/gridfinity-layout-tool/commit/edf82e008ceb048b9f824bae3acc1136305db15a))

## [4.478.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.478.3...gridfinity-layout-tool-v4.478.4) (2026-08-28)


### Bug Fixes

* **three-preview:** stop WebKit troika worker failures from breaking text ([#3970](https://github.com/andymai/gridfinity-layout-tool/issues/3970)) ([50dc528](https://github.com/andymai/gridfinity-layout-tool/commit/50dc52848228bc9b8f54c7982162826dee635715))

## [4.478.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.478.2...gridfinity-layout-tool-v4.478.3) (2026-08-28)


### Bug Fixes

* **analytics:** drop Safari app-bundle extension throws from error tracking ([#3966](https://github.com/andymai/gridfinity-layout-tool/issues/3966)) ([857c514](https://github.com/andymai/gridfinity-layout-tool/commit/857c514208ea8e430a6891c5fc2f825bacc90e50))
* **bin-inspector:** feedback when bulk height edit hits an all-locked selection ([#3967](https://github.com/andymai/gridfinity-layout-tool/issues/3967)) ([d69a91e](https://github.com/andymai/gridfinity-layout-tool/commit/d69a91ec994510cd460a55b34e33b588f4c02cdf))

## [4.478.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.478.1...gridfinity-layout-tool-v4.478.2) (2026-08-28)


### Bug Fixes

* **generation:** retain slotted dividers and brace lite-base floors ([#3959](https://github.com/andymai/gridfinity-layout-tool/issues/3959)) ([ad2c8cd](https://github.com/andymai/gridfinity-layout-tool/commit/ad2c8cdada324c38c93afaf500749e933ccf283c)), closes [#3957](https://github.com/andymai/gridfinity-layout-tool/issues/3957) [#3958](https://github.com/andymai/gridfinity-layout-tool/issues/3958)

## [4.478.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.478.0...gridfinity-layout-tool-v4.478.1) (2026-08-27)


### Bug Fixes

* **sync:** stop a network push failure from escaping as an unhandled rejection ([#3953](https://github.com/andymai/gridfinity-layout-tool/issues/3953)) ([7a8766d](https://github.com/andymai/gridfinity-layout-tool/commit/7a8766dfd4e60c76248c90ad532395531012ac9a)), closes [#3952](https://github.com/andymai/gridfinity-layout-tool/issues/3952)

## [4.478.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.477.1...gridfinity-layout-tool-v4.478.0) (2026-08-27)


### Features

* **bin-designer:** rework the knife-block cutout editor ([#3950](https://github.com/andymai/gridfinity-layout-tool/issues/3950)) ([a9826ce](https://github.com/andymai/gridfinity-layout-tool/commit/a9826cec7d3967a327c418e3c5f9fcaef8548ce2))


### Bug Fixes

* **generation:** stop a slow cold init from tripping the generation timeout ([#3949](https://github.com/andymai/gridfinity-layout-tool/issues/3949)) ([3913428](https://github.com/andymai/gridfinity-layout-tool/commit/391342837c734557a4b58dd045ec5bb352c25f35))

## [4.477.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.477.0...gridfinity-layout-tool-v4.477.1) (2026-08-27)


### Bug Fixes

* **analytics:** attach the active kernel to export-failure captures ([#3947](https://github.com/andymai/gridfinity-layout-tool/issues/3947)) ([6c7dbe8](https://github.com/andymai/gridfinity-layout-tool/commit/6c7dbe88bccb497d9918201a6dbbf5ddfb48a417)), closes [#3941](https://github.com/andymai/gridfinity-layout-tool/issues/3941)
* **analytics:** pin stable fingerprints for the worker-reset error class ([#3944](https://github.com/andymai/gridfinity-layout-tool/issues/3944)) ([337b7ab](https://github.com/andymai/gridfinity-layout-tool/commit/337b7ab614d4d2d4babfbde908e3e865d391221c))
* **baseplate:** guarantee the fit-test coupon font and correct its labelling copy ([#3946](https://github.com/andymai/gridfinity-layout-tool/issues/3946)) ([907e3b7](https://github.com/andymai/gridfinity-layout-tool/commit/907e3b76960ee7a1d409ed508138f86cb62d57da))
* **bin-designer:** keep a text element's caption centered on its box ([#3917](https://github.com/andymai/gridfinity-layout-tool/issues/3917)) ([19d7bfe](https://github.com/andymai/gridfinity-layout-tool/commit/19d7bfe94017c87cdc3cc5ff6c6fe0e831f3a110))
* **bin-designer:** translate the scoop radius Auto button ([#3936](https://github.com/andymai/gridfinity-layout-tool/issues/3936)) ([5552283](https://github.com/andymai/gridfinity-layout-tool/commit/5552283fdbe41b2d1a529aa40867b925b2e84493))
* **build:** repoint the core-foundation chunk pin at the types directory ([#3919](https://github.com/andymai/gridfinity-layout-tool/issues/3919)) ([39d0488](https://github.com/andymai/gridfinity-layout-tool/commit/39d0488c75ce4c4015ce1b2c4c8501fbe1626a98))

## [4.477.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.476.1...gridfinity-layout-tool-v4.477.0) (2026-08-26)


### Features

* **bin-designer:** add a Text tool to the cutout editor ([#3914](https://github.com/andymai/gridfinity-layout-tool/issues/3914)) ([db39911](https://github.com/andymai/gridfinity-layout-tool/commit/db39911e20c330a29163f977d8eb4758f94fcc86))
* **bin-designer:** expose text relief depth in the cutout editor ([#3909](https://github.com/andymai/gridfinity-layout-tool/issues/3909)) ([67f2f38](https://github.com/andymai/gridfinity-layout-tool/commit/67f2f386c6a96a4e92219c3a7cbb5d2777d3fedc))
* **bin-designer:** make an explicit cutout label size a target, not a ceiling ([#3912](https://github.com/andymai/gridfinity-layout-tool/issues/3912)) ([838826e](https://github.com/andymai/gridfinity-layout-tool/commit/838826e0ea2343cf04a0776fa202e06996de3cdb))


### Bug Fixes

* **analytics:** cap per-session exception captures and stale-bundle retries ([#3913](https://github.com/andymai/gridfinity-layout-tool/issues/3913)) ([b8ebb26](https://github.com/andymai/gridfinity-layout-tool/commit/b8ebb260bbf46d234c64cd9b78f50116af55948d))


### Performance

* **analytics:** persist the $set dedupe across pageloads ([#3911](https://github.com/andymai/gridfinity-layout-tool/issues/3911)) ([3aef81d](https://github.com/andymai/gridfinity-layout-tool/commit/3aef81dfb90a60c00125b6c080b142e98151139b))
* **analytics:** trim web vitals, divider commits, and the render-error event ([#3915](https://github.com/andymai/gridfinity-layout-tool/issues/3915)) ([cfb0c1d](https://github.com/andymai/gridfinity-layout-tool/commit/cfb0c1d18b9357438f72e741d506fd725341e53a))

## [4.476.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.476.0...gridfinity-layout-tool-v4.476.1) (2026-08-26)


### Bug Fixes

* **analytics:** drop WebKit navigation aborts and WebView bridge noise ([#3906](https://github.com/andymai/gridfinity-layout-tool/issues/3906)) ([6572b7b](https://github.com/andymai/gridfinity-layout-tool/commit/6572b7b3ee98a2dd63c62d857a6367af063005d6))
* **analytics:** recognise Firefox's wording for the canvas teardown race ([#3905](https://github.com/andymai/gridfinity-layout-tool/issues/3905)) ([1c81039](https://github.com/andymai/gridfinity-layout-tool/commit/1c810391b6dc974de04e8204e8f70af3dee49e28))
* **generation:** tell a browser that cannot run the kernel so ([#3903](https://github.com/andymai/gridfinity-layout-tool/issues/3903)) ([56aee6d](https://github.com/andymai/gridfinity-layout-tool/commit/56aee6d1ac7270a14f7865861658064daf4a4883))

## [4.476.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.475.0...gridfinity-layout-tool-v4.476.0) (2026-08-25)


### Features

* **bin-designer:** give a label caption a second line ([#3895](https://github.com/andymai/gridfinity-layout-tool/issues/3895)) ([19e42fd](https://github.com/andymai/gridfinity-layout-tool/commit/19e42fd11b37e4c818ce5d9802c9220e9f857b35))


### Bug Fixes

* **generation:** recognise every browser's wording for a failed asset ([#3896](https://github.com/andymai/gridfinity-layout-tool/issues/3896)) ([57b68b4](https://github.com/andymai/gridfinity-layout-tool/commit/57b68b44aca356f9c4945470bd9dd8d03656ee11))
* **shell:** recover a route chunk onto the build that actually has it ([#3899](https://github.com/andymai/gridfinity-layout-tool/issues/3899)) ([1e274d2](https://github.com/andymai/gridfinity-layout-tool/commit/1e274d290a89d803c9acb8cf5b92d4409ce2b3c0))

## [4.475.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.474.0...gridfinity-layout-tool-v4.475.0) (2026-08-25)


### Features

* **bin-designer:** nest cutout groups ([#3881](https://github.com/andymai/gridfinity-layout-tool/issues/3881)) ([9d042d8](https://github.com/andymai/gridfinity-layout-tool/commit/9d042d81ea0f2067b87b36f700112d4b6a6b209a))
* **bin-designer:** variants that stay in step with the design they came from ([#3877](https://github.com/andymai/gridfinity-layout-tool/issues/3877)) ([aee1d20](https://github.com/andymai/gridfinity-layout-tool/commit/aee1d205a70c31f80a372b88370dcdad265f8a72))
* **whats-new:** rebuild the modal's information architecture ([#3876](https://github.com/andymai/gridfinity-layout-tool/issues/3876)) ([e49be61](https://github.com/andymai/gridfinity-layout-tool/commit/e49be6117bef773987b7927d55da0eb0fac38f2b))


### Bug Fixes

* **analytics:** capture each unhandled error once ([#3890](https://github.com/andymai/gridfinity-layout-tool/issues/3890)) ([ee93fc0](https://github.com/andymai/gridfinity-layout-tool/commit/ee93fc02454a7f4363591571c80aca75fabbc8f9))
* **analytics:** stop reporting the canvas teardown race as an app error ([#3888](https://github.com/andymai/gridfinity-layout-tool/issues/3888)) ([73309ff](https://github.com/andymai/gridfinity-layout-tool/commit/73309ff057dc14583c88db082d6f8819fb4dbffc))
* **bin-designer:** lock every surface a variant's params can be edited from ([#3879](https://github.com/andymai/gridfinity-layout-tool/issues/3879)) ([5815819](https://github.com/andymai/gridfinity-layout-tool/commit/58158194cb10d3569f94378a3feb6b3ba96dd723))
* **bin-designer:** span dividers across the overhang-expanded interior ([#3887](https://github.com/andymai/gridfinity-layout-tool/issues/3887)) ([4b80069](https://github.com/andymai/gridfinity-layout-tool/commit/4b80069becd39a37b7c1247deb9c73f00fc6ebc7))
* **shell:** keep a failed background mount from taking the app down ([#3889](https://github.com/andymai/gridfinity-layout-tool/issues/3889)) ([d296b19](https://github.com/andymai/gridfinity-layout-tool/commit/d296b19106a8b19e284823b47b662ae75f41ddba))

## [4.474.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.473.0...gridfinity-layout-tool-v4.474.0) (2026-08-25)


### Features

* **bin-designer:** allow wall text on solid bins ([#3860](https://github.com/andymai/gridfinity-layout-tool/issues/3860)) ([9858582](https://github.com/andymai/gridfinity-layout-tool/commit/98585822ae6707f6b8d91d5fa072698338df50da))
* **bin-designer:** branch a design from any saved version ([#3875](https://github.com/andymai/gridfinity-layout-tool/issues/3875)) ([9e0aad6](https://github.com/andymai/gridfinity-layout-tool/commit/9e0aad6a9b137720d06ef6134fb84757ab5f151d))
* **bin-designer:** repeat a boolean group, and label every copy of a repeat ([#3871](https://github.com/andymai/gridfinity-layout-tool/issues/3871)) ([6224e95](https://github.com/andymai/gridfinity-layout-tool/commit/6224e952767c4d3ea79c9e288873ccef1335c8be))
* **bin-designer:** resize a cutout about its own center when a size is typed ([#3864](https://github.com/andymai/gridfinity-layout-tool/issues/3864)) ([0874c66](https://github.com/andymai/gridfinity-layout-tool/commit/0874c66aef2c334ffcdebf19bd11b6a278c78f85))
* **bin-designer:** save named versions of a design and restore them ([#3873](https://github.com/andymai/gridfinity-layout-tool/issues/3873)) ([418c258](https://github.com/andymai/gridfinity-layout-tool/commit/418c258456ec9315de161ca409e112cf664af941))
* **sync:** sync design versions across devices ([#3874](https://github.com/andymai/gridfinity-layout-tool/issues/3874)) ([3242839](https://github.com/andymai/gridfinity-layout-tool/commit/32428398e8cc58fa22daec7205a34a4ba2bdb8be))


### Bug Fixes

* **bin-designer:** hold each shape's center when resizing a multi-selection ([#3872](https://github.com/andymai/gridfinity-layout-tool/issues/3872)) ([a298028](https://github.com/andymai/gridfinity-layout-tool/commit/a298028e1c44dbaeae0bf13e80cff886c4ef086d))
* **ci:** upload source maps from the Vercel build ([#3865](https://github.com/andymai/gridfinity-layout-tool/issues/3865)) ([0a5b04f](https://github.com/andymai/gridfinity-layout-tool/commit/0a5b04f829d0b32e6e5f970768a57ea042be81ff))
* **lid:** weld a hinged bin's knuckles to the lip so they survive export ([#3868](https://github.com/andymai/gridfinity-layout-tool/issues/3868)) ([04cd8a6](https://github.com/andymai/gridfinity-layout-tool/commit/04cd8a6437925221bdafb0583d2622724762d7c8)), closes [#3861](https://github.com/andymai/gridfinity-layout-tool/issues/3861)


### Performance

* **ci:** move the twelve costliest generator files off the PR path ([#3867](https://github.com/andymai/gridfinity-layout-tool/issues/3867)) ([3d57431](https://github.com/andymai/gridfinity-layout-tool/commit/3d57431b4572684b7ef033e45d2a1ed4f62ee1ae))
* **ci:** restore the ESLint cache in CI ([#3866](https://github.com/andymai/gridfinity-layout-tool/issues/3866)) ([75670d8](https://github.com/andymai/gridfinity-layout-tool/commit/75670d889ce2f50798e86266bda0ff3162977469))
* **ci:** shard the main-branch suite and merge coverage ([#3870](https://github.com/andymai/gridfinity-layout-tool/issues/3870)) ([282d958](https://github.com/andymai/gridfinity-layout-tool/commit/282d9585bf63694ca1494882f1d1318fab9d9f77))
* **ci:** widen core test shards from three to six ([#3869](https://github.com/andymai/gridfinity-layout-tool/issues/3869)) ([c31cf56](https://github.com/andymai/gridfinity-layout-tool/commit/c31cf562ea40e1359a9efb30cde3b7761d5c61ad))

## [4.473.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.472.0...gridfinity-layout-tool-v4.473.0) (2026-08-24)


### Features

* **bin-designer:** offer centering as a way out of the clipped-cutout warning ([#3859](https://github.com/andymai/gridfinity-layout-tool/issues/3859)) ([0b6adc7](https://github.com/andymai/gridfinity-layout-tool/commit/0b6adc7c9bbe31623824ac6b2a3960bc99deca9c))
* **whats-new:** summarize recent updates after an app update ([#3850](https://github.com/andymai/gridfinity-layout-tool/issues/3850)) ([d4467be](https://github.com/andymai/gridfinity-layout-tool/commit/d4467bec64ee49a80d4e2d0f7e5a4bce6af0c681))


### Bug Fixes

* **bin-designer:** make stashEntryMask the whole usability gate ([#3856](https://github.com/andymai/gridfinity-layout-tool/issues/3856)) ([ecd9079](https://github.com/andymai/gridfinity-layout-tool/commit/ecd9079dd86cbe7c128b924f7a678cdf591183b8))
* **bin-designer:** preserve merged bento footprints through move, clone and stash ([#3849](https://github.com/andymai/gridfinity-layout-tool/issues/3849)) ([1f0e2f5](https://github.com/andymai/gridfinity-layout-tool/commit/1f0e2f51f85230367652483618b26299614a4b3c))
* **bin-designer:** shrink oversized cutouts when bringing them back on board ([#3846](https://github.com/andymai/gridfinity-layout-tool/issues/3846)) ([3f1c89e](https://github.com/andymai/gridfinity-layout-tool/commit/3f1c89e43226eaba6ca87fe2c28e563ea1d2fbeb))
* **bin-designer:** stop CompactNumberInput no-op writes that loop the renderer ([#3858](https://github.com/andymai/gridfinity-layout-tool/issues/3858)) ([d691cce](https://github.com/andymai/gridfinity-layout-tool/commit/d691cce688452b5f09d82f6c89f993e3b0baf25c))
* **design-linking:** make unlink actually clear a bin's linked design ([#3848](https://github.com/andymai/gridfinity-layout-tool/issues/3848)) ([fa355c2](https://github.com/andymai/gridfinity-layout-tool/commit/fa355c26dcf56a80ee1855c3797d31611117d452)), closes [#3830](https://github.com/andymai/gridfinity-layout-tool/issues/3830)
* **height:** stop rewriting typed mm heights via coarse unit snapping ([#3847](https://github.com/andymai/gridfinity-layout-tool/issues/3847)) ([1d773b9](https://github.com/andymai/gridfinity-layout-tool/commit/1d773b9c4e2e8dfe82cf1b36ebb2f0b24125b492))
* **skills:** quote the json-schemas description so its frontmatter parses ([#3853](https://github.com/andymai/gridfinity-layout-tool/issues/3853)) ([955a017](https://github.com/andymai/gridfinity-layout-tool/commit/955a017610ec027a31bb1944a4544d0b816268d1))

## [4.472.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.471.7...gridfinity-layout-tool-v4.472.0) (2026-08-24)


### Features

* **design-system:** collapse overflowing segmented controls into a balanced grid ([#3826](https://github.com/andymai/gridfinity-layout-tool/issues/3826)) ([8d5ae10](https://github.com/andymai/gridfinity-layout-tool/commit/8d5ae107ea6f4c33aa831cdcc0a952abfdce8bc7))
* **workshop:** multi-select, on-canvas resize, and camera tools ([#3823](https://github.com/andymai/gridfinity-layout-tool/issues/3823)) ([5306aa4](https://github.com/andymai/gridfinity-layout-tool/commit/5306aa46938bdc18d891a9ea241edda9d602c712))


### Bug Fixes

* **labs:** correct the Workshop flag warning about layout placement ([#3824](https://github.com/andymai/gridfinity-layout-tool/issues/3824)) ([6d07382](https://github.com/andymai/gridfinity-layout-tool/commit/6d073825e6f185d27724dd8a344f6e33a34b1a5b))

## [4.471.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.471.6...gridfinity-layout-tool-v4.471.7) (2026-08-24)


### Bug Fixes

* **generation:** cut rotated mesh imprints clockwise like the editor ([#3818](https://github.com/andymai/gridfinity-layout-tool/issues/3818)) ([c849e9e](https://github.com/andymai/gridfinity-layout-tool/commit/c849e9e7819ef57c18bd8fc40e0027b86d924e44))

## [4.471.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.471.5...gridfinity-layout-tool-v4.471.6) (2026-08-24)


### Bug Fixes

* **designer:** measure multi-select transforms by visual bounds ([#3816](https://github.com/andymai/gridfinity-layout-tool/issues/3816)) ([6159113](https://github.com/andymai/gridfinity-layout-tool/commit/6159113bb09f1ab01cbce92a9614e02345aae93d)), closes [#3807](https://github.com/andymai/gridfinity-layout-tool/issues/3807)
* **designer:** rotate validation silhouettes clockwise like the renderer ([#3814](https://github.com/andymai/gridfinity-layout-tool/issues/3814)) ([b0853fc](https://github.com/andymai/gridfinity-layout-tool/commit/b0853fcc93097698f5aadfdb818315d2c138a978)), closes [#3805](https://github.com/andymai/gridfinity-layout-tool/issues/3805)

## [4.471.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.471.4...gridfinity-layout-tool-v4.471.5) (2026-08-24)


### Bug Fixes

* **designer:** sample the true ellipse in the pathfinder preview ([#3813](https://github.com/andymai/gridfinity-layout-tool/issues/3813)) ([f4351e0](https://github.com/andymai/gridfinity-layout-tool/commit/f4351e0d968ec806c4028cd7e825f5c13f95a8ad)), closes [#3806](https://github.com/andymai/gridfinity-layout-tool/issues/3806)

## [4.471.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.471.3...gridfinity-layout-tool-v4.471.4) (2026-08-24)


### Bug Fixes

* **designer:** warn when a cutout's cut depth cannot be fully generated ([#3811](https://github.com/andymai/gridfinity-layout-tool/issues/3811)) ([25f7e71](https://github.com/andymai/gridfinity-layout-tool/commit/25f7e71e19856c6788667fd7056b104d6e72ec0a))

## [4.471.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.471.2...gridfinity-layout-tool-v4.471.3) (2026-08-24)


### Bug Fixes

* **designer:** ghost outline follows the cutout's true shape and cut ([#3809](https://github.com/andymai/gridfinity-layout-tool/issues/3809)) ([ec722f1](https://github.com/andymai/gridfinity-layout-tool/commit/ec722f14a208d00d6123167e7b71f2bc2d494c25))

## [4.471.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.471.1...gridfinity-layout-tool-v4.471.2) (2026-08-24)


### Bug Fixes

* **designer:** arrange repeats by their full pattern extent ([#3803](https://github.com/andymai/gridfinity-layout-tool/issues/3803)) ([dc08ea1](https://github.com/andymai/gridfinity-layout-tool/commit/dc08ea12cab616d230a4e6cee3795224732b0f76)), closes [#3799](https://github.com/andymai/gridfinity-layout-tool/issues/3799)

## [4.471.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.471.0...gridfinity-layout-tool-v4.471.1) (2026-08-24)


### Bug Fixes

* **designer:** keep cutout canvas overlays below the context menu ([#3801](https://github.com/andymai/gridfinity-layout-tool/issues/3801)) ([e5c268b](https://github.com/andymai/gridfinity-layout-tool/commit/e5c268b254243ef0bc1fe4092b9a54d26ac7225a)), closes [#3798](https://github.com/andymai/gridfinity-layout-tool/issues/3798)

## [4.471.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.470.0...gridfinity-layout-tool-v4.471.0) (2026-08-24)


### Features

* **designer:** lean angle for custom cutouts ([#3795](https://github.com/andymai/gridfinity-layout-tool/issues/3795)) ([bb1e90c](https://github.com/andymai/gridfinity-layout-tool/commit/bb1e90c987eca28be602a9c8c3df4f9702a0bd70))

## [4.470.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.469.0...gridfinity-layout-tool-v4.470.0) (2026-08-23)


### Features

* **generation:** magnet and screw holes on half-size feet ([#3781](https://github.com/andymai/gridfinity-layout-tool/issues/3781)) ([caaa9b0](https://github.com/andymai/gridfinity-layout-tool/commit/caaa9b0003b1f3124dccf6b7933b75b08f995e59))

## [4.469.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.468.0...gridfinity-layout-tool-v4.469.0) (2026-08-23)


### Features

* **workshop:** four showcase templates on the new parts ([#3787](https://github.com/andymai/gridfinity-layout-tool/issues/3787)) ([6ddfe25](https://github.com/andymai/gridfinity-layout-tool/commit/6ddfe256bb66b51b76988f10706881f93cb5c376))

## [4.468.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.467.0...gridfinity-layout-tool-v4.468.0) (2026-08-23)


### Features

* **workshop:** embossed and engraved labels on flat-faced parts ([#3785](https://github.com/andymai/gridfinity-layout-tool/issues/3785)) ([2a8d7ed](https://github.com/andymai/gridfinity-layout-tool/commit/2a8d7ed50b389898df98d8d1e258b08f13a8128b))

## [4.467.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.466.0...gridfinity-layout-tool-v4.467.0) (2026-08-23)


### Features

* **workshop:** angled bore bank part ([#3783](https://github.com/andymai/gridfinity-layout-tool/issues/3783)) ([c79b542](https://github.com/andymai/gridfinity-layout-tool/commit/c79b542c1a47fcbdab4db06c42878eba32657bad))

## [4.466.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.465.0...gridfinity-layout-tool-v4.466.0) (2026-08-23)


### Features

* **workshop:** comb slot rack and tiered riser parts ([#3782](https://github.com/andymai/gridfinity-layout-tool/issues/3782)) ([c6cba6b](https://github.com/andymai/gridfinity-layout-tool/commit/c6cba6b7d61888cc38bf5ca3a4f7ec9f805ac9f3))

## [4.465.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.464.0...gridfinity-layout-tool-v4.465.0) (2026-08-23)


### Features

* **workshop:** wedge base with tilted deck and flat socket ([#3779](https://github.com/andymai/gridfinity-layout-tool/issues/3779)) ([55f66f3](https://github.com/andymai/gridfinity-layout-tool/commit/55f66f3efa6827e6439927ca0b53eadbaa5d463e))

## [4.464.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.463.0...gridfinity-layout-tool-v4.464.0) (2026-08-23)


### Features

* **workshop:** counterbored tapered tubes and presentation tilt ([#3776](https://github.com/andymai/gridfinity-layout-tool/issues/3776)) ([a2e1688](https://github.com/andymai/gridfinity-layout-tool/commit/a2e168830ac6338e0520177600cc1eb9b11f331f))

## [4.463.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.462.0...gridfinity-layout-tool-v4.463.0) (2026-08-23)


### Features

* **bento:** non-rectangular compartments and merged leftover space ([#3773](https://github.com/andymai/gridfinity-layout-tool/issues/3773)) ([ef5cc87](https://github.com/andymai/gridfinity-layout-tool/commit/ef5cc87aba66cc4291e29758245904b790cefc16))

## [4.462.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.461.0...gridfinity-layout-tool-v4.462.0) (2026-08-23)


### Features

* **workshop:** canvas UX — presets, snap widget, context menu, shortcuts ([#3772](https://github.com/andymai/gridfinity-layout-tool/issues/3772)) ([3e5fb04](https://github.com/andymai/gridfinity-layout-tool/commit/3e5fb048a8ecc5627c36e2f86b1b0721e62d8a20))

## [4.461.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.460.0...gridfinity-layout-tool-v4.461.0) (2026-08-23)


### Features

* **workshop:** panel refresh on the cutout editor idioms ([#3770](https://github.com/andymai/gridfinity-layout-tool/issues/3770)) ([cb2ec5a](https://github.com/andymai/gridfinity-layout-tool/commit/cb2ec5a6df9789af8bdc895afb469dee17ecebb7))

## [4.460.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.459.1...gridfinity-layout-tool-v4.460.0) (2026-08-23)


### Features

* **workshop:** give parts a designed edge language ([#3768](https://github.com/andymai/gridfinity-layout-tool/issues/3768)) ([29a5661](https://github.com/andymai/gridfinity-layout-tool/commit/29a5661f4e402f39e8fac79312d738231cf68084))

## [4.459.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.459.0...gridfinity-layout-tool-v4.459.1) (2026-08-23)


### Bug Fixes

* **generation:** clip a tapered bin's raised floor to the wall ([#3766](https://github.com/andymai/gridfinity-layout-tool/issues/3766)) ([cc9fba6](https://github.com/andymai/gridfinity-layout-tool/commit/cc9fba60d453641a0c2fad12c46298acb4ec2f98))

## [4.459.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.458.0...gridfinity-layout-tool-v4.459.0) (2026-08-23)


### Features

* **workshop:** rotation gizmo and snap alignment guides ([#3764](https://github.com/andymai/gridfinity-layout-tool/issues/3764)) ([ade63d0](https://github.com/andymai/gridfinity-layout-tool/commit/ade63d00d316315586725bab7724f3d4e61080d0))

## [4.458.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.457.0...gridfinity-layout-tool-v4.458.0) (2026-08-23)


### Features

* **community:** publish Workshop assemblies from the designer ([#3761](https://github.com/andymai/gridfinity-layout-tool/issues/3761)) ([60d2651](https://github.com/andymai/gridfinity-layout-tool/commit/60d2651fec94dfba0049e827c886621c5f983a83))


### Bug Fixes

* **bin-designer:** stop side-panel controls clipping their content ([#3752](https://github.com/andymai/gridfinity-layout-tool/issues/3752)) ([a1e6eb0](https://github.com/andymai/gridfinity-layout-tool/commit/a1e6eb0199b1ccba2c6f2d69ce438e658d78d9d5))

## [4.457.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.456.0...gridfinity-layout-tool-v4.457.0) (2026-08-23)


### Features

* **community:** render, remix, and place published assemblies ([#3760](https://github.com/andymai/gridfinity-layout-tool/issues/3760)) ([1e03c2b](https://github.com/andymai/gridfinity-layout-tool/commit/1e03c2be7f33e9902454844efed4865a0ce0aa28))

## [4.456.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.455.0...gridfinity-layout-tool-v4.456.0) (2026-08-23)


### Features

* **community:** accept Workshop assemblies server-side ([#3758](https://github.com/andymai/gridfinity-layout-tool/issues/3758)) ([a7b56df](https://github.com/andymai/gridfinity-layout-tool/commit/a7b56df640b1dcc12a707d32e1c3be460771bf34))

## [4.455.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.454.0...gridfinity-layout-tool-v4.455.0) (2026-08-23)


### Features

* **workshop:** carry assemblies in shared and archived layouts ([#3755](https://github.com/andymai/gridfinity-layout-tool/issues/3755)) ([dc32c11](https://github.com/andymai/gridfinity-layout-tool/commit/dc32c115e2bdda3e9e462f3b386ca07f90dbd618))

## [4.454.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.453.0...gridfinity-layout-tool-v4.454.0) (2026-08-23)


### Features

* **workshop:** export placed assemblies from layout ZIP and inspector ([#3754](https://github.com/andymai/gridfinity-layout-tool/issues/3754)) ([2757bd3](https://github.com/andymai/gridfinity-layout-tool/commit/2757bd33881721a28bc6666058230c039f27eacd))

## [4.453.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.452.0...gridfinity-layout-tool-v4.453.0) (2026-08-23)


### Features

* **workshop:** render real assembly meshes in the drawer preview ([#3749](https://github.com/andymai/gridfinity-layout-tool/issues/3749)) ([a327022](https://github.com/andymai/gridfinity-layout-tool/commit/a3270228f38767a62b11591741eb0c6eb1610324))

## [4.452.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.451.0...gridfinity-layout-tool-v4.452.0) (2026-08-23)


### Features

* **workshop:** place assemblies in drawer layouts ([#3747](https://github.com/andymai/gridfinity-layout-tool/issues/3747)) ([5ba594d](https://github.com/andymai/gridfinity-layout-tool/commit/5ba594d51e3bf4a070963b2c00776ab4a0948d16))

## [4.451.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.450.0...gridfinity-layout-tool-v4.451.0) (2026-08-23)


### Features

* **workshop:** polish pass from the ship review ([#3744](https://github.com/andymai/gridfinity-layout-tool/issues/3744)) ([524b87d](https://github.com/andymai/gridfinity-layout-tool/commit/524b87d4a6a0f78120ef5ee9098c533847c32ae5))

## [4.450.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.449.0...gridfinity-layout-tool-v4.450.0) (2026-08-23)


### Features

* **schema:** make the JSON format docs discoverable ([#3739](https://github.com/andymai/gridfinity-layout-tool/issues/3739)) ([00d5946](https://github.com/andymai/gridfinity-layout-tool/commit/00d59461658fc999eb5283a46df316e07730526d))

## [4.449.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.448.0...gridfinity-layout-tool-v4.449.0) (2026-08-23)


### Features

* **schema:** publish JSON Schemas for layout and bin design files ([#3735](https://github.com/andymai/gridfinity-layout-tool/issues/3735)) ([e6e6a20](https://github.com/andymai/gridfinity-layout-tool/commit/e6e6a203f79f965eeb248381778693b81666df26))

## [4.448.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.447.0...gridfinity-layout-tool-v4.448.0) (2026-08-23)


### Features

* **workshop:** tap-to-place touch adaptation ([#3737](https://github.com/andymai/gridfinity-layout-tool/issues/3737)) ([24d055b](https://github.com/andymai/gridfinity-layout-tool/commit/24d055b8c6e91fcd0dbc0439303b72f22dac18eb))

## [4.447.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.446.0...gridfinity-layout-tool-v4.447.0) (2026-08-23)


### Features

* **workshop:** migrate tool racks into Workshop and retire item_kinds ([#3734](https://github.com/andymai/gridfinity-layout-tool/issues/3734)) ([7406e4b](https://github.com/andymai/gridfinity-layout-tool/commit/7406e4b594a01e0831ca28a8e73e6e511f1b378e))

## [4.446.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.445.0...gridfinity-layout-tool-v4.446.0) (2026-08-23)


### Features

* **workshop:** advisory printability checker ([#3732](https://github.com/andymai/gridfinity-layout-tool/issues/3732)) ([310f247](https://github.com/andymai/gridfinity-layout-tool/commit/310f247f6f8d816b57c9c222085cd4c14053d40c))

## [4.445.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.444.0...gridfinity-layout-tool-v4.445.0) (2026-08-23)


### Features

* **workshop:** library autosave, cloud sync, and the server validation mirror ([#3730](https://github.com/andymai/gridfinity-layout-tool/issues/3730)) ([b9ee772](https://github.com/andymai/gridfinity-layout-tool/commit/b9ee77225f5502acb7dffcba341c72746f048c53))

## [4.444.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.443.0...gridfinity-layout-tool-v4.444.0) (2026-08-23)


### Features

* **workshop:** arrays, mirror, sibling arrange, and starter templates ([#3729](https://github.com/andymai/gridfinity-layout-tool/issues/3729)) ([25355c2](https://github.com/andymai/gridfinity-layout-tool/commit/25355c22e42349d090988a54405ea836ec5faee6))
* **workshop:** cutter profile picker and scan bridge ([#3727](https://github.com/andymai/gridfinity-layout-tool/issues/3727)) ([7806196](https://github.com/andymai/gridfinity-layout-tool/commit/7806196422ec235edc35985db43bb69ecc0bead1))

## [4.443.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.442.0...gridfinity-layout-tool-v4.443.0) (2026-08-23)


### Features

* **workshop:** sharpen swap and hologram scan-in ([#3726](https://github.com/andymai/gridfinity-layout-tool/issues/3726)) ([32b4b00](https://github.com/andymai/gridfinity-layout-tool/commit/32b4b006ee2c1343408a59f721bb76330906c6fb))
* **workshop:** worker generator, exact geometry, and STL/STEP/3MF export ([#3724](https://github.com/andymai/gridfinity-layout-tool/issues/3724)) ([94944f7](https://github.com/andymai/gridfinity-layout-tool/commit/94944f7b8489f10eedab9dfacd2a1942a7e7d8b4))

## [4.442.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.441.0...gridfinity-layout-tool-v4.442.0) (2026-08-22)


### Features

* **workshop:** 3D proxy editor with part placement, stacking, and undo ([#3722](https://github.com/andymai/gridfinity-layout-tool/issues/3722)) ([9bd4764](https://github.com/andymai/gridfinity-layout-tool/commit/9bd476415e8fc3dad303bce5e65658be2738d600))

## [4.441.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.440.4...gridfinity-layout-tool-v4.441.0) (2026-08-22)


### Features

* **workshop:** add the assembly item kind and schema behind a labs flag ([#3720](https://github.com/andymai/gridfinity-layout-tool/issues/3720)) ([779ca69](https://github.com/andymai/gridfinity-layout-tool/commit/779ca69b3c51e1c4ec3e062cb3be3a7999802ebb))

## [4.440.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.440.3...gridfinity-layout-tool-v4.440.4) (2026-08-22)


### Bug Fixes

* **baseplate:** let the plate page turn half-grid mode back off ([#3718](https://github.com/andymai/gridfinity-layout-tool/issues/3718)) ([2996b3b](https://github.com/andymai/gridfinity-layout-tool/commit/2996b3b4bc789eb4079e4b2f927bcde2d26da397))

## [4.440.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.440.2...gridfinity-layout-tool-v4.440.3) (2026-08-22)


### Bug Fixes

* **generation:** pass tessellation angular tolerance in radians ([#3716](https://github.com/andymai/gridfinity-layout-tool/issues/3716)) ([21520ef](https://github.com/andymai/gridfinity-layout-tool/commit/21520ef78ad1ef9bcc11708867f098c4b416cadd))

## [4.440.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.440.1...gridfinity-layout-tool-v4.440.2) (2026-08-22)


### Bug Fixes

* **bin-designer:** start stacking-lip color above the bin's top surface ([#3713](https://github.com/andymai/gridfinity-layout-tool/issues/3713)) ([6d05a2b](https://github.com/andymai/gridfinity-layout-tool/commit/6d05a2b90cf628cd4d0be1918df343942f441b37)), closes [#3705](https://github.com/andymai/gridfinity-layout-tool/issues/3705)

## [4.440.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.440.0...gridfinity-layout-tool-v4.440.1) (2026-08-22)


### Bug Fixes

* **generation:** give every bin the spec's 7mm dead space ([#3709](https://github.com/andymai/gridfinity-layout-tool/issues/3709)) ([5ebfdf1](https://github.com/andymai/gridfinity-layout-tool/commit/5ebfdf1a89a9eb2baf6e7a021f0ecb0e15015430))

## [4.440.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.439.0...gridfinity-layout-tool-v4.440.0) (2026-08-22)


### Features

* **bin-designer:** add a measuring tool and widen the ruler's snapping ([#3706](https://github.com/andymai/gridfinity-layout-tool/issues/3706)) ([0c2beca](https://github.com/andymai/gridfinity-layout-tool/commit/0c2beca22786937c8e52af1605f3c50e92813dab))

## [4.439.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.438.3...gridfinity-layout-tool-v4.439.0) (2026-08-22)


### Features

* **bin-designer:** make the cutout fill level reachable and floor-anchored ([#3701](https://github.com/andymai/gridfinity-layout-tool/issues/3701)) ([6cd3399](https://github.com/andymai/gridfinity-layout-tool/commit/6cd33998c55caa896dda5d59a631f2824f3791dd))

## [4.438.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.438.2...gridfinity-layout-tool-v4.438.3) (2026-08-22)


### Bug Fixes

* **baseplate:** place screw holes symmetrically about the piece centre ([#3699](https://github.com/andymai/gridfinity-layout-tool/issues/3699)) ([b7b95ff](https://github.com/andymai/gridfinity-layout-tool/commit/b7b95ff9127d5fce3c3009b652f709248906427f))

## [4.438.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.438.1...gridfinity-layout-tool-v4.438.2) (2026-08-22)


### Bug Fixes

* **bin-designer:** take the detachable floor from the spec's dead space ([#3704](https://github.com/andymai/gridfinity-layout-tool/issues/3704)) ([4a6eb01](https://github.com/andymai/gridfinity-layout-tool/commit/4a6eb01e2d0120c4c154a3a95095cdf1659ca68b))

## [4.438.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.438.0...gridfinity-layout-tool-v4.438.1) (2026-08-22)


### Bug Fixes

* **bin-designer:** make detachable feet press on by hand ([#3700](https://github.com/andymai/gridfinity-layout-tool/issues/3700)) ([c83f644](https://github.com/andymai/gridfinity-layout-tool/commit/c83f644e5fd02cbff24b9ca07454fe8b8357c99b))

## [4.438.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.437.0...gridfinity-layout-tool-v4.438.0) (2026-08-22)


### Features

* **grid-editor:** charge linked designs' real rise into stacking collision ([#3694](https://github.com/andymai/gridfinity-layout-tool/issues/3694)) ([41958dd](https://github.com/andymai/gridfinity-layout-tool/commit/41958dd0be6114646a5303186a446162e5b69821))

## [4.437.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.436.0...gridfinity-layout-tool-v4.437.0) (2026-08-22)


### Features

* **bin-designer:** place saved designs into the layout from My Designs ([#3692](https://github.com/andymai/gridfinity-layout-tool/issues/3692)) ([0ecb3f1](https://github.com/andymai/gridfinity-layout-tool/commit/0ecb3f1df472c2a9b99fe3372866a63b671dfd55))

## [4.436.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.435.5...gridfinity-layout-tool-v4.436.0) (2026-08-21)


### Features

* **bin-designer:** make diagonal dividers discoverable from the grid ([#3690](https://github.com/andymai/gridfinity-layout-tool/issues/3690)) ([ed07ce3](https://github.com/andymai/gridfinity-layout-tool/commit/ed07ce3891e08b97b63b22f156f90045f1010ffd))

## [4.435.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.435.4...gridfinity-layout-tool-v4.435.5) (2026-08-21)


### Bug Fixes

* **baseplate:** report the plate the drawer shape is cut to, and let the grid move inside it ([#3688](https://github.com/andymai/gridfinity-layout-tool/issues/3688)) ([02ccc49](https://github.com/andymai/gridfinity-layout-tool/commit/02ccc498d7fe86300a3c370e230fd6dc778bdc00))

## [4.435.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.435.3...gridfinity-layout-tool-v4.435.4) (2026-08-21)


### Bug Fixes

* **split-bin:** cut the rebuilt lip with the wall pattern ([#3686](https://github.com/andymai/gridfinity-layout-tool/issues/3686)) ([df710a3](https://github.com/andymai/gridfinity-layout-tool/commit/df710a30da41999d632962b6b3703d9f21cbea80))

## [4.435.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.435.2...gridfinity-layout-tool-v4.435.3) (2026-08-21)


### Bug Fixes

* **split-bin:** keep the split body's own lip in its dimensions ([#3684](https://github.com/andymai/gridfinity-layout-tool/issues/3684)) ([e04e98b](https://github.com/andymai/gridfinity-layout-tool/commit/e04e98b9cd63d5e03e9bb277a6d75d58fcdb5050))

## [4.435.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.435.1...gridfinity-layout-tool-v4.435.2) (2026-08-21)


### Bug Fixes

* **split-bin:** seat a cutout's shoulder round-over on the lip, not the wall top ([#3681](https://github.com/andymai/gridfinity-layout-tool/issues/3681)) ([d7cc414](https://github.com/andymai/gridfinity-layout-tool/commit/d7cc414f1520eeca658274342558f1bc9122c612)), closes [#3680](https://github.com/andymai/gridfinity-layout-tool/issues/3680)

## [4.435.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.435.0...gridfinity-layout-tool-v4.435.1) (2026-08-21)


### Bug Fixes

* **ci:** exhaustiveness check was asserting on one file, not 2,382 ([#3676](https://github.com/andymai/gridfinity-layout-tool/issues/3676)) ([cf6ea72](https://github.com/andymai/gridfinity-layout-tool/commit/cf6ea72ffb3774f6f0105360feb06305e4745f6b))

## [4.435.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.434.0...gridfinity-layout-tool-v4.435.0) (2026-08-21)


### Features

* **bin-designer:** lean compartment dividers off vertical ([#3664](https://github.com/andymai/gridfinity-layout-tool/issues/3664)) ([544fc49](https://github.com/andymai/gridfinity-layout-tool/commit/544fc49e7c4961eccd3f6bf9abf8c79554d7a9fc))

## [4.434.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.433.1...gridfinity-layout-tool-v4.434.0) (2026-08-20)


### Features

* **lid:** hinged lids with a filament pin ([#3661](https://github.com/andymai/gridfinity-layout-tool/issues/3661)) ([4111be2](https://github.com/andymai/gridfinity-layout-tool/commit/4111be2eac894bd845b256d37b2289a063337c8c))

## [4.433.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.433.0...gridfinity-layout-tool-v4.433.1) (2026-08-20)


### Bug Fixes

* **split:** cut a split bin's lip in the frame its body was built in ([#3659](https://github.com/andymai/gridfinity-layout-tool/issues/3659)) ([5729217](https://github.com/andymai/gridfinity-layout-tool/commit/57292170e172211a76605dba75853adaabcb2686)), closes [#3648](https://github.com/andymai/gridfinity-layout-tool/issues/3648)

## [4.433.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.432.0...gridfinity-layout-tool-v4.433.0) (2026-08-20)


### Features

* **cutout-editor:** fill the bin with a repeat in one click ([#3656](https://github.com/andymai/gridfinity-layout-tool/issues/3656)) ([b750851](https://github.com/andymai/gridfinity-layout-tool/commit/b750851e18ced60902f55bb4e2b04852c0c40a9f)), closes [#3641](https://github.com/andymai/gridfinity-layout-tool/issues/3641)

## [4.432.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.431.0...gridfinity-layout-tool-v4.432.0) (2026-08-20)


### Features

* **cutout-editor:** make the canvas viewport hold still ([#3652](https://github.com/andymai/gridfinity-layout-tool/issues/3652)) ([8243e1b](https://github.com/andymai/gridfinity-layout-tool/commit/8243e1b4458a86e4ab49490e36cc868f39c76e55))

## [4.431.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.430.0...gridfinity-layout-tool-v4.431.0) (2026-08-20)


### Features

* **cutout-editor:** let repeats nest and overlap ([#3650](https://github.com/andymai/gridfinity-layout-tool/issues/3650)) ([5872f86](https://github.com/andymai/gridfinity-layout-tool/commit/5872f86fb9237f05541eb1d3d15cd1991c682e90))

## [4.430.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.429.0...gridfinity-layout-tool-v4.430.0) (2026-08-20)


### Features

* **cutout-editor:** center a selection on one axis at a time ([#3647](https://github.com/andymai/gridfinity-layout-tool/issues/3647)) ([4a6c5d6](https://github.com/andymai/gridfinity-layout-tool/commit/4a6c5d6edbe1f98643c745b647b055515c3e2cb5))

## [4.429.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.428.2...gridfinity-layout-tool-v4.429.0) (2026-08-20)


### Features

* **bin-designer:** offer the design JSON from the export dialog ([#3649](https://github.com/andymai/gridfinity-layout-tool/issues/3649)) ([867a761](https://github.com/andymai/gridfinity-layout-tool/commit/867a76196bee3c6b1866c99dc133700ddd63312d)), closes [#3640](https://github.com/andymai/gridfinity-layout-tool/issues/3640)

## [4.428.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.428.1...gridfinity-layout-tool-v4.428.2) (2026-08-20)


### Bug Fixes

* **bin-designer:** resolve the interior card against the style it claims ([#3644](https://github.com/andymai/gridfinity-layout-tool/issues/3644)) ([344b673](https://github.com/andymai/gridfinity-layout-tool/commit/344b6738f35c86d29dd2523b77dae6d00e8a9f8d))

## [4.428.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.428.0...gridfinity-layout-tool-v4.428.1) (2026-08-20)


### Bug Fixes

* **drawer-shape:** release the grid floor an axis's measurement already holds ([#3643](https://github.com/andymai/gridfinity-layout-tool/issues/3643)) ([434cba1](https://github.com/andymai/gridfinity-layout-tool/commit/434cba1fded2abcb507be1cc67c5f996fe8e4421)), closes [#3635](https://github.com/andymai/gridfinity-layout-tool/issues/3635)

## [4.428.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.427.1...gridfinity-layout-tool-v4.428.0) (2026-08-19)


### Features

* **bin-designer:** give the multi-color accent bands adjustable heights ([#3631](https://github.com/andymai/gridfinity-layout-tool/issues/3631)) ([8775b53](https://github.com/andymai/gridfinity-layout-tool/commit/8775b53c46d545fe84ef9078b12a17275be82507))

## [4.427.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.427.0...gridfinity-layout-tool-v4.427.1) (2026-08-19)


### Bug Fixes

* **api:** accept a lid-lip colour grid on share and sync ([#3629](https://github.com/andymai/gridfinity-layout-tool/issues/3629)) ([60dbd03](https://github.com/andymai/gridfinity-layout-tool/commit/60dbd03a1d09cfa33b26ee3de367a4711bfa1b68))

## [4.427.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.426.6...gridfinity-layout-tool-v4.427.0) (2026-08-19)


### Features

* **bin-designer:** carry a design's overhang on its registry entry ([#3626](https://github.com/andymai/gridfinity-layout-tool/issues/3626)) ([f7b7fde](https://github.com/andymai/gridfinity-layout-tool/commit/f7b7fde4c01bde8fc5887b556f370316ebc87504))

## [4.426.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.426.5...gridfinity-layout-tool-v4.426.6) (2026-08-19)


### Bug Fixes

* **print-export:** list the pieces the exporter actually cuts ([#3624](https://github.com/andymai/gridfinity-layout-tool/issues/3624)) ([998a783](https://github.com/andymai/gridfinity-layout-tool/commit/998a7839d556149203822828b6d5849436acd53e))

## [4.426.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.426.4...gridfinity-layout-tool-v4.426.5) (2026-08-19)


### Bug Fixes

* **drawer-shape:** bound a custom perimeter by the drawer, not by the grid ([#3622](https://github.com/andymai/gridfinity-layout-tool/issues/3622)) ([392e2e4](https://github.com/andymai/gridfinity-layout-tool/commit/392e2e43f3158274363faa72fcb61b2c087d8ee0))

## [4.426.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.426.3...gridfinity-layout-tool-v4.426.4) (2026-08-19)


### Bug Fixes

* **baseplate:** draw the split mini-map in millimetres, on one shared box ([#3619](https://github.com/andymai/gridfinity-layout-tool/issues/3619)) ([ae3d51f](https://github.com/andymai/gridfinity-layout-tool/commit/ae3d51f67985a9b1bdac726af88e265860ecbba9)), closes [#3613](https://github.com/andymai/gridfinity-layout-tool/issues/3613)

## [4.426.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.426.2...gridfinity-layout-tool-v4.426.3) (2026-08-19)


### Bug Fixes

* **bin-designer:** charge a bin's overhang against the print bed when planning a split ([#3618](https://github.com/andymai/gridfinity-layout-tool/issues/3618)) ([be48b26](https://github.com/andymai/gridfinity-layout-tool/commit/be48b268246ae425d8a7c66d0d2ee070e831bd4a))

## [4.426.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.426.1...gridfinity-layout-tool-v4.426.2) (2026-08-19)


### Bug Fixes

* **generation:** place a split bin's stacking lip on the collar-raised rim ([#3616](https://github.com/andymai/gridfinity-layout-tool/issues/3616)) ([7348d79](https://github.com/andymai/gridfinity-layout-tool/commit/7348d791fbafeca04271386aefeaed1d145e03f3)), closes [#3615](https://github.com/andymai/gridfinity-layout-tool/issues/3615)

## [4.426.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.426.0...gridfinity-layout-tool-v4.426.1) (2026-08-18)


### Bug Fixes

* **generation:** key slot cuts on the divider they accept ([#3610](https://github.com/andymai/gridfinity-layout-tool/issues/3610)) ([ea53364](https://github.com/andymai/gridfinity-layout-tool/commit/ea53364449b924bb62e24452f816d3362b7a3b84))

## [4.426.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.425.0...gridfinity-layout-tool-v4.426.0) (2026-08-18)


### Features

* **bin-designer:** a type system for engraved text ([#3608](https://github.com/andymai/gridfinity-layout-tool/issues/3608)) ([ddc4c9a](https://github.com/andymai/gridfinity-layout-tool/commit/ddc4c9a827468cf16a804b1bc6e96b60e76eeb9c))

## [4.425.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.12...gridfinity-layout-tool-v4.425.0) (2026-08-18)


### Features

* **bin-designer:** knife blocks with blade slots and handle rests ([#3606](https://github.com/andymai/gridfinity-layout-tool/issues/3606)) ([7c1babc](https://github.com/andymai/gridfinity-layout-tool/commit/7c1babca54d6ef111693477da10c1b40b641d3d7))

## [4.424.12](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.11...gridfinity-layout-tool-v4.424.12) (2026-08-18)


### Bug Fixes

* **generation:** key every cache on what its builder actually reads ([#3603](https://github.com/andymai/gridfinity-layout-tool/issues/3603)) ([5522916](https://github.com/andymai/gridfinity-layout-tool/commit/552291630e813d93fd282ff56ca5131a7a98e7c4))

## [4.424.11](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.10...gridfinity-layout-tool-v4.424.11) (2026-08-18)


### Bug Fixes

* **bin-designer:** close the cross-feature seams the iteration-3 probes surfaced ([#3601](https://github.com/andymai/gridfinity-layout-tool/issues/3601)) ([8ae2a7b](https://github.com/andymai/gridfinity-layout-tool/commit/8ae2a7be5c615acdd552c9241c93bb5f057a475b))

## [4.424.10](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.9...gridfinity-layout-tool-v4.424.10) (2026-08-18)


### Bug Fixes

* **bin-designer:** reactive export readiness, resilient sample exports, live label refits ([#3599](https://github.com/andymai/gridfinity-layout-tool/issues/3599)) ([67faa17](https://github.com/andymai/gridfinity-layout-tool/commit/67faa173ec53d28f8f97c114100258042d464a79))

## [4.424.9](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.8...gridfinity-layout-tool-v4.424.9) (2026-08-18)


### Bug Fixes

* **bin-designer:** reach the screw corners, follow the feet plan in estimates, guard socket merges ([#3597](https://github.com/andymai/gridfinity-layout-tool/issues/3597)) ([5e0be21](https://github.com/andymai/gridfinity-layout-tool/commit/5e0be212c1cc1f470bdcfb9132bc7f2718522f43))

## [4.424.8](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.7...gridfinity-layout-tool-v4.424.8) (2026-08-18)


### Bug Fixes

* **bin-designer:** keep Bento colours honest through clears, duplicates and shifted walls ([#3595](https://github.com/andymai/gridfinity-layout-tool/issues/3595)) ([07c19c4](https://github.com/andymai/gridfinity-layout-tool/commit/07c19c471728ba9b400957c655e5f5af0faaaa6a))

## [4.424.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.6...gridfinity-layout-tool-v4.424.7) (2026-08-18)


### Bug Fixes

* **bin-designer:** keep the relief escape hatch reachable and stop silent batch drops ([#3593](https://github.com/andymai/gridfinity-layout-tool/issues/3593)) ([a77a48e](https://github.com/andymai/gridfinity-layout-tool/commit/a77a48e7bc3d480813d21d575e3a0097afab1758))

## [4.424.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.5...gridfinity-layout-tool-v4.424.6) (2026-08-18)


### Bug Fixes

* **bin-designer:** honest lid-cutout window corners, hidden ghosts, and the colour gate ([#3590](https://github.com/andymai/gridfinity-layout-tool/issues/3590)) ([fac59e0](https://github.com/andymai/gridfinity-layout-tool/commit/fac59e0b11ea3da131444bf97cdd0e4b78284565))

## [4.424.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.4...gridfinity-layout-tool-v4.424.5) (2026-08-18)


### Bug Fixes

* **bin-designer:** measure the fit-test card the way the builder cuts it ([#3589](https://github.com/andymai/gridfinity-layout-tool/issues/3589)) ([6f13895](https://github.com/andymai/gridfinity-layout-tool/commit/6f138956f52485cf9ca96b9e718a9fa237d5c62e))

## [4.424.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.3...gridfinity-layout-tool-v4.424.4) (2026-08-18)


### Bug Fixes

* **bin-designer:** align label-socket planning frames and unblock the socket editor ([#3587](https://github.com/andymai/gridfinity-layout-tool/issues/3587)) ([f830ba9](https://github.com/andymai/gridfinity-layout-tool/commit/f830ba9668408137c2a44742125f52fac6f14a80))

## [4.424.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.2...gridfinity-layout-tool-v4.424.3) (2026-08-18)


### Bug Fixes

* **bin-designer:** make detachable feet honest about placement, preview frame and stale caches ([#3585](https://github.com/andymai/gridfinity-layout-tool/issues/3585)) ([9582069](https://github.com/andymai/gridfinity-layout-tool/commit/95820699d68de54973f900f5222927180ca94537))

## [4.424.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.1...gridfinity-layout-tool-v4.424.2) (2026-08-18)


### Bug Fixes

* **generation:** harden the sliding lid against corners, crowns, cutouts and phantom relief ([#3583](https://github.com/andymai/gridfinity-layout-tool/issues/3583)) ([1cd0812](https://github.com/andymai/gridfinity-layout-tool/commit/1cd08122454e55fae4db7ff22918f58627e67b63))

## [4.424.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.424.0...gridfinity-layout-tool-v4.424.1) (2026-08-18)


### Bug Fixes

* **layout:** correct the drawer-ceiling model for slide lids, plates and lipless stacks ([#3581](https://github.com/andymai/gridfinity-layout-tool/issues/3581)) ([d3872ff](https://github.com/andymai/gridfinity-layout-tool/commit/d3872ffa44670a312828221500fbc4dcae6de199))

## [4.424.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.423.0...gridfinity-layout-tool-v4.424.0) (2026-08-18)


### Features

* **layout:** check the printed layout against the measured drawer height ([#3579](https://github.com/andymai/gridfinity-layout-tool/issues/3579)) ([1cbff48](https://github.com/andymai/gridfinity-layout-tool/commit/1cbff48a2e98582c5cb0eaf67d19789521dbf3aa))

## [4.423.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.422.0...gridfinity-layout-tool-v4.423.0) (2026-08-18)


### Features

* **bin-designer:** swappable label sockets for cutout bins ([#3577](https://github.com/andymai/gridfinity-layout-tool/issues/3577)) ([a6114b7](https://github.com/andymai/gridfinity-layout-tool/commit/a6114b78fee4a90c48bec07ee5d1bca36ad103ab))

## [4.422.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.421.0...gridfinity-layout-tool-v4.422.0) (2026-08-18)


### Features

* **bin-designer:** add sliding lids ([#3575](https://github.com/andymai/gridfinity-layout-tool/issues/3575)) ([b38310a](https://github.com/andymai/gridfinity-layout-tool/commit/b38310a50d84bb561c9d8682f900b54374a5d2c3))

## [4.421.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.420.0...gridfinity-layout-tool-v4.421.0) (2026-08-17)


### Features

* **bin-designer:** print a fit test for cutouts ([#3572](https://github.com/andymai/gridfinity-layout-tool/issues/3572)) ([95c610f](https://github.com/andymai/gridfinity-layout-tool/commit/95c610f94be492ceba0004456dbe4d0ace8be067)), closes [#3541](https://github.com/andymai/gridfinity-layout-tool/issues/3541)

## [4.420.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.419.1...gridfinity-layout-tool-v4.420.0) (2026-08-17)


### Features

* **bin-designer:** show lid cutout keep-outs instead of clipping silently ([#3570](https://github.com/andymai/gridfinity-layout-tool/issues/3570)) ([ed720c1](https://github.com/andymai/gridfinity-layout-tool/commit/ed720c10059df55cc8fc580602ed9fef7c7cf5f9)), closes [#3563](https://github.com/andymai/gridfinity-layout-tool/issues/3563)

## [4.419.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.419.0...gridfinity-layout-tool-v4.419.1) (2026-08-17)


### Bug Fixes

* **bin-designer:** finish the detachable feet's remaining surfaces ([#3565](https://github.com/andymai/gridfinity-layout-tool/issues/3565)) ([9ff7678](https://github.com/andymai/gridfinity-layout-tool/commit/9ff76784b5bde901e66e21317e0fea2d539f216e))
* **generation:** honour hidden cutouts in the bin's cavity builder ([#3568](https://github.com/andymai/gridfinity-layout-tool/issues/3568)) ([00d9812](https://github.com/andymai/gridfinity-layout-tool/commit/00d9812838a64291099d515e0056c5addeb756d3)), closes [#3561](https://github.com/andymai/gridfinity-layout-tool/issues/3561)

## [4.419.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.418.2...gridfinity-layout-tool-v4.419.0) (2026-08-17)


### Features

* **bin-designer:** cut holes in a generated lid ([#3544](https://github.com/andymai/gridfinity-layout-tool/issues/3544)) ([7b5ae40](https://github.com/andymai/gridfinity-layout-tool/commit/7b5ae40b80f067d7b60c222e729409b51244cba3))

## [4.418.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.418.1...gridfinity-layout-tool-v4.418.2) (2026-08-17)


### Bug Fixes

* **generation:** one answer to whether a bin has detachable feet ([#3558](https://github.com/andymai/gridfinity-layout-tool/issues/3558)) ([8ea9b79](https://github.com/andymai/gridfinity-layout-tool/commit/8ea9b79e0a838688081872ab1f6edcf5512ea0a7))

## [4.418.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.418.0...gridfinity-layout-tool-v4.418.1) (2026-08-17)


### Bug Fixes

* **bin-designer:** finish detachable feet ([#3556](https://github.com/andymai/gridfinity-layout-tool/issues/3556)) ([9464cb6](https://github.com/andymai/gridfinity-layout-tool/commit/9464cb6e0e3b609c62ca84a0edd66ceb29842715))

## [4.418.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.417.0...gridfinity-layout-tool-v4.418.0) (2026-08-17)


### Features

* **bin-designer:** detachable feet ([#3543](https://github.com/andymai/gridfinity-layout-tool/issues/3543)) ([9752e2d](https://github.com/andymai/gridfinity-layout-tool/commit/9752e2de496ad0ec51277c1e5c507af9f23ea296))

## [4.417.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.416.0...gridfinity-layout-tool-v4.417.0) (2026-08-16)


### Features

* **bin-designer:** surface the cutout tile feature as Repeat, and detect hand-built patterns ([#3539](https://github.com/andymai/gridfinity-layout-tool/issues/3539)) ([3bbfa62](https://github.com/andymai/gridfinity-layout-tool/commit/3bbfa627fade53c4990f65aaf52fd28341cdd062))

## [4.416.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.415.0...gridfinity-layout-tool-v4.416.0) (2026-08-16)


### Features

* **bin-designer:** round the shoulders where a wall cutout meets the rim ([#3535](https://github.com/andymai/gridfinity-layout-tool/issues/3535)) ([4031882](https://github.com/andymai/gridfinity-layout-tool/commit/4031882102d0373d23885da48f732a5bea75a6d8))

## [4.415.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.414.2...gridfinity-layout-tool-v4.415.0) (2026-08-16)


### Features

* **bin-designer:** add an underside lightweight floor mode ([#3531](https://github.com/andymai/gridfinity-layout-tool/issues/3531)) ([47cd4db](https://github.com/andymai/gridfinity-layout-tool/commit/47cd4db4408f23bd09cbfc953789116f1de164a6))

## [4.414.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.414.1...gridfinity-layout-tool-v4.414.2) (2026-08-16)


### Bug Fixes

* **bin-inspector:** measure the stacking junction instead of assuming the lip ([#3529](https://github.com/andymai/gridfinity-layout-tool/issues/3529)) ([b3ceaff](https://github.com/andymai/gridfinity-layout-tool/commit/b3ceaff64cf1d7a49ecff0cd6fd2cfcf51363e32))

## [4.414.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.414.0...gridfinity-layout-tool-v4.414.1) (2026-08-16)


### Bug Fixes

* **print-export:** recalibrate the bin base volume against measured solids ([#3528](https://github.com/andymai/gridfinity-layout-tool/issues/3528)) ([091c53b](https://github.com/andymai/gridfinity-layout-tool/commit/091c53b04506efaf66b2f3641089fe8d87893b65))

## [4.414.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.413.0...gridfinity-layout-tool-v4.414.0) (2026-08-16)


### Features

* **bin-designer:** raise the bin height cap to 50 units ([#3518](https://github.com/andymai/gridfinity-layout-tool/issues/3518)) ([7acd50e](https://github.com/andymai/gridfinity-layout-tool/commit/7acd50e1414ed119bbf53d964a3ea0d83a1cbd46))

## [4.413.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.412.1...gridfinity-layout-tool-v4.413.0) (2026-08-16)


### Features

* **analytics:** key the upper milestones on designer depth ([#3517](https://github.com/andymai/gridfinity-layout-tool/issues/3517)) ([a3702cc](https://github.com/andymai/gridfinity-layout-tool/commit/a3702cc7bb97d1d9fe828d3bd7c4c91a020227d0))

## [4.412.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.412.0...gridfinity-layout-tool-v4.412.1) (2026-08-15)


### Bug Fixes

* **ux:** stop losing the geometry engine and the export button ([#3512](https://github.com/andymai/gridfinity-layout-tool/issues/3512)) ([5738f77](https://github.com/andymai/gridfinity-layout-tool/commit/5738f77ec34a14bc6b62d397d23e8ee91d3554c4))

## [4.412.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.411.1...gridfinity-layout-tool-v4.412.0) (2026-08-15)


### Features

* **bento:** merge only the bins you select ([#3510](https://github.com/andymai/gridfinity-layout-tool/issues/3510)) ([b222bec](https://github.com/andymai/gridfinity-layout-tool/commit/b222bec0eb7274a5185f38b74bb93ae3a035e230))

## [4.411.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.411.0...gridfinity-layout-tool-v4.411.1) (2026-08-15)


### Performance

* stop re-paying for work already done ([#3508](https://github.com/andymai/gridfinity-layout-tool/issues/3508)) ([0ac2582](https://github.com/andymai/gridfinity-layout-tool/commit/0ac25823ef2a3515e56179e38c664c4d60566d85))

## [4.411.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.410.0...gridfinity-layout-tool-v4.411.0) (2026-08-15)


### Features

* **supporters:** recognize Ko-fi supporters in the app ([#3506](https://github.com/andymai/gridfinity-layout-tool/issues/3506)) ([beeafdf](https://github.com/andymai/gridfinity-layout-tool/commit/beeafdfded3c115a97bf171f340e3a84d146c9e5))

## [4.410.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.409.2...gridfinity-layout-tool-v4.410.0) (2026-08-14)


### Features

* **export:** split oversized bins into pieces for STEP ([#3501](https://github.com/andymai/gridfinity-layout-tool/issues/3501)) ([#3504](https://github.com/andymai/gridfinity-layout-tool/issues/3504)) ([c55bdc5](https://github.com/andymai/gridfinity-layout-tool/commit/c55bdc5a4f21ca44c1cc7818d780a55052128f19))

## [4.409.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.409.1...gridfinity-layout-tool-v4.409.2) (2026-08-14)


### Bug Fixes

* **preview:** fit the floor name label to its band ([#3502](https://github.com/andymai/gridfinity-layout-tool/issues/3502)) ([43c98b6](https://github.com/andymai/gridfinity-layout-tool/commit/43c98b63a5199b81c792ecec9625cb4a0d3480d9))

## [4.409.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.409.0...gridfinity-layout-tool-v4.409.1) (2026-08-14)


### Bug Fixes

* **lid:** clip custom-shape click rails around cutouts and handles ([#3482](https://github.com/andymai/gridfinity-layout-tool/issues/3482)) ([#3499](https://github.com/andymai/gridfinity-layout-tool/issues/3499)) ([de6158c](https://github.com/andymai/gridfinity-layout-tool/commit/de6158cd1505f3ad94aa6a0a89d94aabd671f8b8))

## [4.409.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.408.2...gridfinity-layout-tool-v4.409.0) (2026-08-14)


### Features

* **lid:** relieve the interior of custom-shape bins ([#3497](https://github.com/andymai/gridfinity-layout-tool/issues/3497)) ([77b2ba6](https://github.com/andymai/gridfinity-layout-tool/commit/77b2ba61258b99aa10576ac545c29efcd1c23c5b))

## [4.408.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.408.1...gridfinity-layout-tool-v4.408.2) (2026-08-14)


### Bug Fixes

* **lid:** segment click rails around cutouts and handles ([#3495](https://github.com/andymai/gridfinity-layout-tool/issues/3495)) ([17da70b](https://github.com/andymai/gridfinity-layout-tool/commit/17da70b47e981806f6a8293aa813f8cb5741e14f))

## [4.408.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.408.0...gridfinity-layout-tool-v4.408.1) (2026-08-14)


### Bug Fixes

* **bento:** unify the Experimental badge on the info tone ([#3493](https://github.com/andymai/gridfinity-layout-tool/issues/3493)) ([9da910f](https://github.com/andymai/gridfinity-layout-tool/commit/9da910f2a8bee5609857bfbcdb32e5217186d080))

## [4.408.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.407.0...gridfinity-layout-tool-v4.408.0) (2026-08-14)


### Features

* **bento:** per-compartment shadow-box colours ([#3491](https://github.com/andymai/gridfinity-layout-tool/issues/3491)) ([511aa65](https://github.com/andymai/gridfinity-layout-tool/commit/511aa654d1e511ed2c637e51f4f7d7aed5a9ac75))

## [4.407.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.406.1...gridfinity-layout-tool-v4.407.0) (2026-08-14)


### Features

* **bento:** graduate the Bento designer out of Labs ([#3489](https://github.com/andymai/gridfinity-layout-tool/issues/3489)) ([441f8e8](https://github.com/andymai/gridfinity-layout-tool/commit/441f8e807f02cfa730f0cb7afeec0c24f7e175cf))

## [4.406.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.406.0...gridfinity-layout-tool-v4.406.1) (2026-08-14)


### Bug Fixes

* resolve code-scanning alert [#81](https://github.com/andymai/gridfinity-layout-tool/issues/81) by flooring nanoid to 3.3.18 ([#3485](https://github.com/andymai/gridfinity-layout-tool/issues/3485)) ([9fd6e50](https://github.com/andymai/gridfinity-layout-tool/commit/9fd6e50fa7991581e1a880298a03a9767f035c40))

## [4.406.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.405.1...gridfinity-layout-tool-v4.406.0) (2026-08-14)


### Features

* **lid:** carve the seating envelope out of the interior ([#3477](https://github.com/andymai/gridfinity-layout-tool/issues/3477)) ([#3484](https://github.com/andymai/gridfinity-layout-tool/issues/3484)) ([404910d](https://github.com/andymai/gridfinity-layout-tool/commit/404910d4c1f9c696f3cfe9cbd989d478532e0e3c))

## [4.405.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.405.0...gridfinity-layout-tool-v4.405.1) (2026-08-14)


### Bug Fixes

* **lid:** notch click rails around compartment dividers ([#3477](https://github.com/andymai/gridfinity-layout-tool/issues/3477)) ([#3479](https://github.com/andymai/gridfinity-layout-tool/issues/3479)) ([e259230](https://github.com/andymai/gridfinity-layout-tool/commit/e259230c4191307da73100e8199a2de976cc219e))

## [4.405.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.404.3...gridfinity-layout-tool-v4.405.0) (2026-08-13)


### Features

* **bin-designer:** per-axis foot lattice for half-offset bins ([#3473](https://github.com/andymai/gridfinity-layout-tool/issues/3473)) ([ac3310a](https://github.com/andymai/gridfinity-layout-tool/commit/ac3310a92396d98adbfed3447dacc442dde0e650))

## [4.404.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.404.2...gridfinity-layout-tool-v4.404.3) (2026-08-13)


### Bug Fixes

* **bin-designer:** arrange cutout groups as one body ([#3470](https://github.com/andymai/gridfinity-layout-tool/issues/3470)) ([0eb57e7](https://github.com/andymai/gridfinity-layout-tool/commit/0eb57e7c7d48cdd79042b3f41e15f1dd707045f8)), closes [#3468](https://github.com/andymai/gridfinity-layout-tool/issues/3468)

## [4.404.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.404.1...gridfinity-layout-tool-v4.404.2) (2026-08-13)


### Bug Fixes

* **community:** detail modal and print reporting polish ([#3469](https://github.com/andymai/gridfinity-layout-tool/issues/3469)) ([aed3517](https://github.com/andymai/gridfinity-layout-tool/commit/aed3517b152773301bc67b63f600e9ec616c641e))

## [4.404.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.404.0...gridfinity-layout-tool-v4.404.1) (2026-08-12)


### Bug Fixes

* **baseplate:** take the half unit that fits when typing plate dimensions ([#3464](https://github.com/andymai/gridfinity-layout-tool/issues/3464)) ([a3a15b4](https://github.com/andymai/gridfinity-layout-tool/commit/a3a15b4ea5e39701d6398123bb692af99a679740))

## [4.404.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.403.0...gridfinity-layout-tool-v4.404.0) (2026-08-12)


### Features

* **bin-designer:** Bentobox workspace usability and polish pass ([#3461](https://github.com/andymai/gridfinity-layout-tool/issues/3461)) ([ea3d038](https://github.com/andymai/gridfinity-layout-tool/commit/ea3d0387989c942dc9a6d77638ec87535c0fce08))

## [4.403.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.402.5...gridfinity-layout-tool-v4.403.0) (2026-08-12)


### Features

* **bin-designer:** draw-to-create Bentobox workspace with stash ([#3459](https://github.com/andymai/gridfinity-layout-tool/issues/3459)) ([b191c24](https://github.com/andymai/gridfinity-layout-tool/commit/b191c2416b0fcf7c1de69f3e390e68e78578f7a4))

## [4.402.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.402.4...gridfinity-layout-tool-v4.402.5) (2026-08-12)


### Bug Fixes

* **baseplate:** cross-cut screw cells into boss pads instead of full floors ([#3457](https://github.com/andymai/gridfinity-layout-tool/issues/3457)) ([bfa924a](https://github.com/andymai/gridfinity-layout-tool/commit/bfa924adfb5a7f128ea1d4aec30fe125e33a34c1))

## [4.402.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.402.3...gridfinity-layout-tool-v4.402.4) (2026-08-12)


### Bug Fixes

* **baseplate:** regenerate the preview when screw, fit-offset or lightweight params change ([#3455](https://github.com/andymai/gridfinity-layout-tool/issues/3455)) ([8fda713](https://github.com/andymai/gridfinity-layout-tool/commit/8fda713cb2fe39f1b7b5733b2c0b1643bfd09974))

## [4.402.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.402.2...gridfinity-layout-tool-v4.402.3) (2026-08-12)


### Bug Fixes

* **lid:** seat the magnet pads under the mating skirt ([#3450](https://github.com/andymai/gridfinity-layout-tool/issues/3450)) ([#3451](https://github.com/andymai/gridfinity-layout-tool/issues/3451)) ([48c740b](https://github.com/andymai/gridfinity-layout-tool/commit/48c740be4a3a5020fb995c90731222f71398621c))

## [4.402.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.402.1...gridfinity-layout-tool-v4.402.2) (2026-08-12)


### Bug Fixes

* **export:** disable STEP for designs with mesh imprint cutouts ([#3449](https://github.com/andymai/gridfinity-layout-tool/issues/3449)) ([#3452](https://github.com/andymai/gridfinity-layout-tool/issues/3452)) ([5b36496](https://github.com/andymai/gridfinity-layout-tool/commit/5b36496c384173e835481663420610e4f652454e))

## [4.402.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.402.0...gridfinity-layout-tool-v4.402.1) (2026-08-12)


### Bug Fixes

* **generation:** namespace the persisted mesh cache by kernel ([#3447](https://github.com/andymai/gridfinity-layout-tool/issues/3447)) ([6969be3](https://github.com/andymai/gridfinity-layout-tool/commit/6969be351b58bcb7462db3da2442cdb59992d201))

## [4.402.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.401.0...gridfinity-layout-tool-v4.402.0) (2026-08-12)


### Features

* **labs:** graduate the baseplate screw holes flag ([#3442](https://github.com/andymai/gridfinity-layout-tool/issues/3442)) ([e8383b8](https://github.com/andymai/gridfinity-layout-tool/commit/e8383b805083a4cc939feea3b242d8f7ba08143e))

## [4.401.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.400.3...gridfinity-layout-tool-v4.401.0) (2026-08-11)


### Features

* rebrand the merge-bins lab as Bento and rebuild its UX ([#3430](https://github.com/andymai/gridfinity-layout-tool/issues/3430)) ([4b79b06](https://github.com/andymai/gridfinity-layout-tool/commit/4b79b06acb2665723fc2041e43a55e8d97e56627))

## [4.400.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.400.2...gridfinity-layout-tool-v4.400.3) (2026-08-11)


### Bug Fixes

* **scoop:** keep the auto ramp out of the click rail's band ([#3434](https://github.com/andymai/gridfinity-layout-tool/issues/3434)) ([#3436](https://github.com/andymai/gridfinity-layout-tool/issues/3436)) ([3217cf9](https://github.com/andymai/gridfinity-layout-tool/commit/3217cf9582167f68648bf4aa6e49725118ef34f5))

## [4.400.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.400.1...gridfinity-layout-tool-v4.400.2) (2026-08-11)


### Bug Fixes

* **lid:** seat magnet posts on the lip, not a socket above it ([#3431](https://github.com/andymai/gridfinity-layout-tool/issues/3431)) ([#3435](https://github.com/andymai/gridfinity-layout-tool/issues/3435)) ([60190fe](https://github.com/andymai/gridfinity-layout-tool/commit/60190fefeb4f033808807b1b648fe4377811b2af))

## [4.400.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.400.0...gridfinity-layout-tool-v4.400.1) (2026-08-11)


### Bug Fixes

* **lid:** skip the click rail on a scooped wall ([#3426](https://github.com/andymai/gridfinity-layout-tool/issues/3426)) ([#3432](https://github.com/andymai/gridfinity-layout-tool/issues/3432)) ([9e9fdea](https://github.com/andymai/gridfinity-layout-tool/commit/9e9fdeabdefb660c14a566a8ad7fce28c6631c7c))

## [4.400.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.399.2...gridfinity-layout-tool-v4.400.0) (2026-08-11)


### Features

* **baseplate:** parametric mount-down screw holes ([#3428](https://github.com/andymai/gridfinity-layout-tool/issues/3428)) ([decbbf6](https://github.com/andymai/gridfinity-layout-tool/commit/decbbf6c33dddff73af6dd652759d737fb235ba1))

## [4.399.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.399.1...gridfinity-layout-tool-v4.399.2) (2026-08-11)


### Bug Fixes

* **scripts:** stop recommending &lt;Input&gt; for file, range and colour inputs ([#3421](https://github.com/andymai/gridfinity-layout-tool/issues/3421)) ([531cb56](https://github.com/andymai/gridfinity-layout-tool/commit/531cb56a26465d52dcb1f462ade11f2adb21cd02))

## [4.399.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.399.0...gridfinity-layout-tool-v4.399.1) (2026-08-11)


### Bug Fixes

* **scripts:** parse JSX in the design-system check instead of grepping lines ([#3418](https://github.com/andymai/gridfinity-layout-tool/issues/3418)) ([548dc91](https://github.com/andymai/gridfinity-layout-tool/commit/548dc91054c139dfaa7979d37b4d5f452a383498))

## [4.399.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.398.2...gridfinity-layout-tool-v4.399.0) (2026-08-11)


### Features

* **design-linking:** merge layout bins into one divided insert ([#3416](https://github.com/andymai/gridfinity-layout-tool/issues/3416)) ([5794a7d](https://github.com/andymai/gridfinity-layout-tool/commit/5794a7da05bb86fe4764b90c0fd51c5b79aad784))

## [4.398.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.398.1...gridfinity-layout-tool-v4.398.2) (2026-08-11)


### Bug Fixes

* **generation:** clip divider pattern under insetted and front-anchored tabs ([#3414](https://github.com/andymai/gridfinity-layout-tool/issues/3414)) ([7484ce1](https://github.com/andymai/gridfinity-layout-tool/commit/7484ce18387b2391aad17c0f03aa675b7cb276b8))

## [4.398.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.398.0...gridfinity-layout-tool-v4.398.1) (2026-08-11)


### Bug Fixes

* **lid:** correct the rail readout, the collar band, and the socket alignment control ([#3412](https://github.com/andymai/gridfinity-layout-tool/issues/3412)) ([9fe47f0](https://github.com/andymai/gridfinity-layout-tool/commit/9fe47f03c7dcafe4adac7920a44afcd411e988d2))

## [4.398.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.397.0...gridfinity-layout-tool-v4.398.0) (2026-08-10)


### Features

* **lid:** keep back rails in the gaps label tabs leave ([#3401](https://github.com/andymai/gridfinity-layout-tool/issues/3401)) ([#3408](https://github.com/andymai/gridfinity-layout-tool/issues/3408)) ([b7a7ff1](https://github.com/andymai/gridfinity-layout-tool/commit/b7a7ff19e833add6e73f24149563d4443290484c))

## [4.397.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.396.0...gridfinity-layout-tool-v4.397.0) (2026-08-10)


### Features

* **labels:** apply tab width in socket mode ([#3402](https://github.com/andymai/gridfinity-layout-tool/issues/3402)) ([#3407](https://github.com/andymai/gridfinity-layout-tool/issues/3407)) ([299716e](https://github.com/andymai/gridfinity-layout-tool/commit/299716eed03f8f015e745bb71f727a80a6edaac6))

## [4.396.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.395.1...gridfinity-layout-tool-v4.396.0) (2026-08-10)


### Features

* **lid:** finer click-rail coverage steps ([#3401](https://github.com/andymai/gridfinity-layout-tool/issues/3401)) ([#3406](https://github.com/andymai/gridfinity-layout-tool/issues/3406)) ([40432f6](https://github.com/andymai/gridfinity-layout-tool/commit/40432f618fbf89a3533819f29887acac24389bd3))

## [4.395.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.395.0...gridfinity-layout-tool-v4.395.1) (2026-08-10)


### Bug Fixes

* **lid:** stop click rails running into label tabs ([#3401](https://github.com/andymai/gridfinity-layout-tool/issues/3401)) ([#3404](https://github.com/andymai/gridfinity-layout-tool/issues/3404)) ([824eec1](https://github.com/andymai/gridfinity-layout-tool/commit/824eec194c01c3299b4e70e5db1786aa4cf4cf58))

## [4.395.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.394.7...gridfinity-layout-tool-v4.395.0) (2026-08-10)


### Features

* **scan:** size scans from a calibration lattice, not one card ([#3038](https://github.com/andymai/gridfinity-layout-tool/issues/3038)) ([#3399](https://github.com/andymai/gridfinity-layout-tool/issues/3399)) ([c1cf715](https://github.com/andymai/gridfinity-layout-tool/commit/c1cf71591bb1d6a79d05196a3780647df80c3092))

## [4.394.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.394.6...gridfinity-layout-tool-v4.394.7) (2026-08-10)


### Performance

* **baseplate:** let the first split plate use the worker pool ([#3395](https://github.com/andymai/gridfinity-layout-tool/issues/3395)) ([671b73a](https://github.com/andymai/gridfinity-layout-tool/commit/671b73a2405cc30845c49bba97329ca88a75969d))

## [4.394.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.394.5...gridfinity-layout-tool-v4.394.6) (2026-08-10)


### Performance

* **baseplate:** paint the instant draft before the Manifold one ([#3393](https://github.com/andymai/gridfinity-layout-tool/issues/3393)) ([3755bbe](https://github.com/andymai/gridfinity-layout-tool/commit/3755bbed4e0b80f55a76a3f71d8b858134887e5a))

## [4.394.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.394.4...gridfinity-layout-tool-v4.394.5) (2026-08-10)


### Performance

* **baseplate:** drop the mesh-result cache that never hits ([#3385](https://github.com/andymai/gridfinity-layout-tool/issues/3385)) ([bf94740](https://github.com/andymai/gridfinity-layout-tool/commit/bf947407dbe239a140838e70b6ed2f680da26dab))

## [4.394.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.394.3...gridfinity-layout-tool-v4.394.4) (2026-08-10)


### Performance

* **generation:** let wall-patterned bins resume the booleaned body ([#3382](https://github.com/andymai/gridfinity-layout-tool/issues/3382)) ([5dc43c9](https://github.com/andymai/gridfinity-layout-tool/commit/5dc43c9b50198e0c4998c076ab4495eecd529dd6))

## [4.394.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.394.2...gridfinity-layout-tool-v4.394.3) (2026-08-10)


### Performance

* **analytics:** cut ingested event volume by ~75% ([#3380](https://github.com/andymai/gridfinity-layout-tool/issues/3380)) ([2b26647](https://github.com/andymai/gridfinity-layout-tool/commit/2b26647202207b13b40b8cee3a49d436ef71f185))

## [4.394.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.394.1...gridfinity-layout-tool-v4.394.2) (2026-08-10)


### Performance

* **bundle:** stop preloading the 3D stack and Liveblocks on first paint ([#3378](https://github.com/andymai/gridfinity-layout-tool/issues/3378)) ([ef81499](https://github.com/andymai/gridfinity-layout-tool/commit/ef814997c8cbfe72d7b95b16b292bce957ed07f5))

## [4.394.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.394.0...gridfinity-layout-tool-v4.394.1) (2026-08-10)


### Performance

* cut Vercel edge requests and build minutes ([#3376](https://github.com/andymai/gridfinity-layout-tool/issues/3376)) ([51de39e](https://github.com/andymai/gridfinity-layout-tool/commit/51de39ec9fa37ae6920eafc0568b2ccd27d71635))

## [4.394.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.393.2...gridfinity-layout-tool-v4.394.0) (2026-08-09)


### Features

* **seo:** add a Gridfinity cutout generator page ([#3373](https://github.com/andymai/gridfinity-layout-tool/issues/3373)) ([fa83f67](https://github.com/andymai/gridfinity-layout-tool/commit/fa83f67c2c30592927de3c0895901ec87a40bff1))

## [4.393.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.393.1...gridfinity-layout-tool-v4.393.2) (2026-08-09)


### Bug Fixes

* **seo:** stop the locale reference pages answering in the SERP ([#3370](https://github.com/andymai/gridfinity-layout-tool/issues/3370)) ([72a432f](https://github.com/andymai/gridfinity-layout-tool/commit/72a432f1376e9296a034a00864d54fc41c9789a3))

## [4.393.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.393.0...gridfinity-layout-tool-v4.393.1) (2026-08-09)


### Bug Fixes

* **seo:** link the two worked-drawer pages from where readers already are ([#3369](https://github.com/andymai/gridfinity-layout-tool/issues/3369)) ([a50424d](https://github.com/andymai/gridfinity-layout-tool/commit/a50424dd84b79b49d5c92f6f5121ed46d59a3b14))

## [4.393.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.392.2...gridfinity-layout-tool-v4.393.0) (2026-08-09)


### Features

* **seo:** give community design pages their own crawlable content ([#3367](https://github.com/andymai/gridfinity-layout-tool/issues/3367)) ([f062b33](https://github.com/andymai/gridfinity-layout-tool/commit/f062b3397155587fab93e282fb04045f6015b5a2))

## [4.392.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.392.1...gridfinity-layout-tool-v4.392.2) (2026-08-09)


### Bug Fixes

* **ui:** size the context menu to its widest item ([#3365](https://github.com/andymai/gridfinity-layout-tool/issues/3365)) ([c7d240a](https://github.com/andymai/gridfinity-layout-tool/commit/c7d240ae1d03218db2c4ed5f6206ea537dee50b2))

## [4.392.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.392.0...gridfinity-layout-tool-v4.392.1) (2026-08-09)


### Bug Fixes

* **seo:** open reference pages with the promise, not the answer ([#3363](https://github.com/andymai/gridfinity-layout-tool/issues/3363)) ([c1a06e6](https://github.com/andymai/gridfinity-layout-tool/commit/c1a06e6e0ff6f328a39a1b877429953654597d76))

## [4.392.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.391.2...gridfinity-layout-tool-v4.392.0) (2026-08-09)


### Features

* **shell:** surface layout ZIP export as a header button ([#3361](https://github.com/andymai/gridfinity-layout-tool/issues/3361)) ([498ef19](https://github.com/andymai/gridfinity-layout-tool/commit/498ef19795dfa046f01527e7129af0de81198ee3))

## [4.391.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.391.1...gridfinity-layout-tool-v4.391.2) (2026-08-09)


### Bug Fixes

* **seo:** bring every page title under the SERP pixel budget ([#3358](https://github.com/andymai/gridfinity-layout-tool/issues/3358)) ([24ee5ad](https://github.com/andymai/gridfinity-layout-tool/commit/24ee5ad56543f14c6d1b5d0b13fa90aa175c513b))

## [4.391.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.391.0...gridfinity-layout-tool-v4.391.1) (2026-08-09)


### Bug Fixes

* **seo:** bring every meta description under the SERP budget ([#3355](https://github.com/andymai/gridfinity-layout-tool/issues/3355)) ([854df86](https://github.com/andymai/gridfinity-layout-tool/commit/854df8603cc809d9d8a0cc7cc9c37fc76b42bba0))

## [4.391.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.390.0...gridfinity-layout-tool-v4.391.0) (2026-08-09)


### Features

* **seo:** make /what-is-gridfinity the canonical answer for the head term ([#3353](https://github.com/andymai/gridfinity-layout-tool/issues/3353)) ([b204589](https://github.com/andymai/gridfinity-layout-tool/commit/b2045892722e4a4edcb6c781a8847cd2b9465456))

## [4.390.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.389.2...gridfinity-layout-tool-v4.390.0) (2026-08-09)


### Features

* **seo:** fix SERP thumbnails, title truncation, and answer-giving snippets ([#3350](https://github.com/andymai/gridfinity-layout-tool/issues/3350)) ([4e2b6ff](https://github.com/andymai/gridfinity-layout-tool/commit/4e2b6ff4f5eb8a90c3e60b6cd6d16bf1e3cdce8c))

## [4.389.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.389.1...gridfinity-layout-tool-v4.389.2) (2026-08-08)


### Performance

* **community:** store a browsing-sized copy of every print photo ([#3342](https://github.com/andymai/gridfinity-layout-tool/issues/3342)) ([2b1d05c](https://github.com/andymai/gridfinity-layout-tool/commit/2b1d05ce954b0dc49ae8e98cf6e2410aad799a6c))

## [4.389.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.389.0...gridfinity-layout-tool-v4.389.1) (2026-08-08)


### Bug Fixes

* **bin-designer:** guard three stale-index faults in the path vertex editor ([#3339](https://github.com/andymai/gridfinity-layout-tool/issues/3339)) ([a135171](https://github.com/andymai/gridfinity-layout-tool/commit/a1351719eea4a417771fedaa9826e88fcddfff93))

## [4.389.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.388.4...gridfinity-layout-tool-v4.389.0) (2026-08-08)


### Features

* **community:** give shared design links their own preview ([#3336](https://github.com/andymai/gridfinity-layout-tool/issues/3336)) ([83625c1](https://github.com/andymai/gridfinity-layout-tool/commit/83625c1e873f3da03709528234e78b4f4e4619bd))

## [4.388.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.388.3...gridfinity-layout-tool-v4.388.4) (2026-08-08)


### Bug Fixes

* **deps:** scope every security override to the major line it floors ([#3327](https://github.com/andymai/gridfinity-layout-tool/issues/3327)) ([1901e51](https://github.com/andymai/gridfinity-layout-tool/commit/1901e51b1e986d4e54d4a79456324b7f53488ddb))

## [4.388.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.388.2...gridfinity-layout-tool-v4.388.3) (2026-08-08)


### Performance

* **community:** build the browse index from concurrent windows ([#3330](https://github.com/andymai/gridfinity-layout-tool/issues/3330)) ([87de862](https://github.com/andymai/gridfinity-layout-tool/commit/87de8621acf4688c935075fe16c568936faf5332))

## [4.388.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.388.1...gridfinity-layout-tool-v4.388.2) (2026-08-08)


### Bug Fixes

* **deps,security:** patch nanoid, js-yaml, and dompurify; drop committed Redis dump ([#3325](https://github.com/andymai/gridfinity-layout-tool/issues/3325)) ([2eb6681](https://github.com/andymai/gridfinity-layout-tool/commit/2eb668145c4e6e05512e4fcf8cf6c6ded67a9902))

## [4.388.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.388.0...gridfinity-layout-tool-v4.388.1) (2026-08-08)


### Bug Fixes

* **community:** correct the detail view's print stat and two contrast failures ([#3328](https://github.com/andymai/gridfinity-layout-tool/issues/3328)) ([abe5373](https://github.com/andymai/gridfinity-layout-tool/commit/abe5373e52c62ffb7cf171a981c82eb7e2bebab2))

## [4.388.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.387.1...gridfinity-layout-tool-v4.388.0) (2026-08-08)


### Features

* **community:** make a narrowed gallery shareable and reload-safe ([#3324](https://github.com/andymai/gridfinity-layout-tool/issues/3324)) ([6f709dc](https://github.com/andymai/gridfinity-layout-tool/commit/6f709dcbc5bdd6005e1b63bdae836caf5f75e602))

## [4.387.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.387.0...gridfinity-layout-tool-v4.387.1) (2026-08-08)


### Bug Fixes

* **community:** browse layout blowout, accessibility, and control polish ([#3322](https://github.com/andymai/gridfinity-layout-tool/issues/3322)) ([ccb7301](https://github.com/andymai/gridfinity-layout-tool/commit/ccb7301f32ae2eae92fcfe4cfc55088c6ae898de))

## [4.387.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.386.3...gridfinity-layout-tool-v4.387.0) (2026-08-08)


### Features

* **bin-designer:** give the lid grip relief a height knob ([#3320](https://github.com/andymai/gridfinity-layout-tool/issues/3320)) ([45dd7c7](https://github.com/andymai/gridfinity-layout-tool/commit/45dd7c7349858868e27ff018d9f1882927a087dc))

## [4.386.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.386.2...gridfinity-layout-tool-v4.386.3) (2026-08-07)


### Bug Fixes

* **auth:** make the user id unreversible ([#3318](https://github.com/andymai/gridfinity-layout-tool/issues/3318)) ([a3bef37](https://github.com/andymai/gridfinity-layout-tool/commit/a3bef37ec974600846a80f3aa2f19cbfdd3c390a))

## [4.386.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.386.1...gridfinity-layout-tool-v4.386.2) (2026-08-07)


### Bug Fixes

* **security:** resolve 14 findings from the 2026-08-07 audit ([#3315](https://github.com/andymai/gridfinity-layout-tool/issues/3315)) ([80ab258](https://github.com/andymai/gridfinity-layout-tool/commit/80ab258e9318b80fa74dd422ce20e82445d8f4d8))

## [4.386.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.386.0...gridfinity-layout-tool-v4.386.1) (2026-08-07)


### Bug Fixes

* **community:** stop the detail filmstrip collapsing, and align modal chrome ([#3314](https://github.com/andymai/gridfinity-layout-tool/issues/3314)) ([5bfe7ae](https://github.com/andymai/gridfinity-layout-tool/commit/5bfe7aeb31b0a5809c28cde667ec0b2a6958f511))

## [4.386.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.385.0...gridfinity-layout-tool-v4.386.0) (2026-08-07)


### Features

* **community:** rebuild the design detail viewing experience ([#3311](https://github.com/andymai/gridfinity-layout-tool/issues/3311)) ([a1dac50](https://github.com/andymai/gridfinity-layout-tool/commit/a1dac50316777b466ae354de04d55c3845f5c54e))

## [4.385.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.384.0...gridfinity-layout-tool-v4.385.0) (2026-08-07)


### Features

* **labs:** gate the sliding tray behind a labs flag ([#3310](https://github.com/andymai/gridfinity-layout-tool/issues/3310)) ([78d9f55](https://github.com/andymai/gridfinity-layout-tool/commit/78d9f55073f434a4a125a6c3e96732b5319e75b6))

## [4.384.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.383.0...gridfinity-layout-tool-v4.384.0) (2026-08-07)


### Features

* **bin-designer:** add the sliding-tray fit test button ([#3308](https://github.com/andymai/gridfinity-layout-tool/issues/3308)) ([0e021b6](https://github.com/andymai/gridfinity-layout-tool/commit/0e021b696277dda4c1ad7308b59b4a348d8ef647))

## [4.383.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.382.0...gridfinity-layout-tool-v4.383.0) (2026-08-07)


### Features

* **bin-designer:** add the sliding tray panel ([#3306](https://github.com/andymai/gridfinity-layout-tool/issues/3306)) ([d1ae592](https://github.com/andymai/gridfinity-layout-tool/commit/d1ae592275799c954495460ee8ca962a882eed22))

## [4.382.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.381.0...gridfinity-layout-tool-v4.382.0) (2026-08-07)


### Features

* **bin-designer:** add a grip relief so a tight lid can be opened ([#3297](https://github.com/andymai/gridfinity-layout-tool/issues/3297)) ([2cf15e6](https://github.com/andymai/gridfinity-layout-tool/commit/2cf15e68af16608078d92ccf8ff77faa577f6308))

## [4.381.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.380.0...gridfinity-layout-tool-v4.381.0) (2026-08-07)


### Features

* **bin-designer:** preview the sliding tray in place, add a fit coupon ([#3300](https://github.com/andymai/gridfinity-layout-tool/issues/3300)) ([58a6328](https://github.com/andymai/gridfinity-layout-tool/commit/58a63285e306286bbee8017b2b22ff500a208e1b))

## [4.380.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.379.4...gridfinity-layout-tool-v4.380.0) (2026-08-07)


### Features

* **generation:** ship the sliding tray as an export piece, with end stops ([#3298](https://github.com/andymai/gridfinity-layout-tool/issues/3298)) ([0339a05](https://github.com/andymai/gridfinity-layout-tool/commit/0339a05ae13d4a736142b02c7afcb527215752f8))

## [4.379.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.379.3...gridfinity-layout-tool-v4.379.4) (2026-08-07)


### Bug Fixes

* **generation:** interlock the triangle wall pattern and keep stamps off corner arcs ([#3294](https://github.com/andymai/gridfinity-layout-tool/issues/3294)) ([415d51d](https://github.com/andymai/gridfinity-layout-tool/commit/415d51d53ee3bd853c52991e63d52b64662baa1a))

## [4.379.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.379.2...gridfinity-layout-tool-v4.379.3) (2026-08-07)


### Bug Fixes

* **generation:** stop wall patterns carving away the sliding-tray rail ([#3293](https://github.com/andymai/gridfinity-layout-tool/issues/3293)) ([7802f2e](https://github.com/andymai/gridfinity-layout-tool/commit/7802f2e45d539af109c8ccd31f7717db3fc56f24))

## [4.379.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.379.1...gridfinity-layout-tool-v4.379.2) (2026-08-07)


### Bug Fixes

* **bin-designer:** halve the sliding-tray clearance to the Gridfinity value ([#3291](https://github.com/andymai/gridfinity-layout-tool/issues/3291)) ([c7a461b](https://github.com/andymai/gridfinity-layout-tool/commit/c7a461bb7660ca719a225637955308c5092353ae))

## [4.379.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.379.0...gridfinity-layout-tool-v4.379.1) (2026-08-07)


### Bug Fixes

* **generation:** make the sliding tray actually rest on its rail ([#3289](https://github.com/andymai/gridfinity-layout-tool/issues/3289)) ([341df44](https://github.com/andymai/gridfinity-layout-tool/commit/341df44f5717bfc375a22d3eb1994a182870cfc5))

## [4.379.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.378.1...gridfinity-layout-tool-v4.379.0) (2026-08-07)


### Features

* sliding-tray model and rail geometry ([#3287](https://github.com/andymai/gridfinity-layout-tool/issues/3287)) ([dbf08f2](https://github.com/andymai/gridfinity-layout-tool/commit/dbf08f208e4c5d2a692cdb7633b8181e20f056bb))

## [4.378.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.378.0...gridfinity-layout-tool-v4.378.1) (2026-08-07)


### Bug Fixes

* **bin-designer:** square wall-cutout corners where no wall remains ([#3283](https://github.com/andymai/gridfinity-layout-tool/issues/3283)) ([cb3ca38](https://github.com/andymai/gridfinity-layout-tool/commit/cb3ca3840bb52a8ed04a5062e85fef47591af5b7))

## [4.378.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.377.1...gridfinity-layout-tool-v4.378.0) (2026-08-07)


### Features

* **bin-designer:** let the cutout editor clear the stacking lip ([#3281](https://github.com/andymai/gridfinity-layout-tool/issues/3281)) ([e696f24](https://github.com/andymai/gridfinity-layout-tool/commit/e696f2498911763f503f4512b0bf853cefb4dd57))

## [4.377.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.377.0...gridfinity-layout-tool-v4.377.1) (2026-08-07)


### Bug Fixes

* **a11y:** give every role="menu" the keyboard contract it advertises ([#3279](https://github.com/andymai/gridfinity-layout-tool/issues/3279)) ([8120f04](https://github.com/andymai/gridfinity-layout-tool/commit/8120f049ffdd6f041863531c84b1a7a959fc3d8f))

## [4.377.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.376.0...gridfinity-layout-tool-v4.377.0) (2026-08-07)


### Features

* **bin-designer:** rebuild the label text information hierarchy ([#3276](https://github.com/andymai/gridfinity-layout-tool/issues/3276)) ([a063308](https://github.com/andymai/gridfinity-layout-tool/commit/a06330834548ac1841febc960649aeb6ddbb1354))

## [4.376.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.375.1...gridfinity-layout-tool-v4.376.0) (2026-08-06)


### Features

* **grid-editor:** lock a bin's size so it moves but never resizes ([#3268](https://github.com/andymai/gridfinity-layout-tool/issues/3268)) ([4b2e407](https://github.com/andymai/gridfinity-layout-tool/commit/4b2e40738dd83a1e6ea6ff52d920dd8b7866754d))

## [4.375.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.375.0...gridfinity-layout-tool-v4.375.1) (2026-08-06)


### Bug Fixes

* **community:** hide the filter rail when there is nothing to narrow ([#3266](https://github.com/andymai/gridfinity-layout-tool/issues/3266)) ([de17645](https://github.com/andymai/gridfinity-layout-tool/commit/de17645edab27fa9a453d9939af0559929e91036))

## [4.375.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.374.1...gridfinity-layout-tool-v4.375.0) (2026-08-06)


### Features

* **community:** replace the nested filter dialog with a filter rail ([#3264](https://github.com/andymai/gridfinity-layout-tool/issues/3264)) ([8de9601](https://github.com/andymai/gridfinity-layout-tool/commit/8de96015f7e24d769a485fd8e516ba439ea7b72c))

## [4.374.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.374.0...gridfinity-layout-tool-v4.374.1) (2026-08-06)


### Bug Fixes

* **deps:** bump brepjs to 18.119.9 and brepkit-wasm to 2.129.8 ([#3262](https://github.com/andymai/gridfinity-layout-tool/issues/3262)) ([70fb3f6](https://github.com/andymai/gridfinity-layout-tool/commit/70fb3f6db6ad92238eb23f620482cfa431cf217b))

## [4.374.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.373.0...gridfinity-layout-tool-v4.374.0) (2026-08-06)


### Features

* **community:** open publishing to any bin, require a description ([#3260](https://github.com/andymai/gridfinity-layout-tool/issues/3260)) ([158e471](https://github.com/andymai/gridfinity-layout-tool/commit/158e471e8e3c185f84585cdd2c3bd286ae76c00c))

## [4.373.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.372.1...gridfinity-layout-tool-v4.373.0) (2026-08-06)


### Features

* **nav:** return the tool switcher to the three editors ([#3256](https://github.com/andymai/gridfinity-layout-tool/issues/3256)) ([6677a0a](https://github.com/andymai/gridfinity-layout-tool/commit/6677a0a5585c5be0d9feddb83a074f850b98512b))

## [4.372.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.372.0...gridfinity-layout-tool-v4.372.1) (2026-08-06)


### Bug Fixes

* **designer:** keep a spacer's body above the socket it stands on ([#3255](https://github.com/andymai/gridfinity-layout-tool/issues/3255)) ([031c83b](https://github.com/andymai/gridfinity-layout-tool/commit/031c83b5187b6414c14ff90b36d7e1b68db3035b))

## [4.372.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.371.1...gridfinity-layout-tool-v4.372.0) (2026-08-06)


### Features

* **community:** mark the shelf edges that hide cards ([#3253](https://github.com/andymai/gridfinity-layout-tool/issues/3253)) ([865ab87](https://github.com/andymai/gridfinity-layout-tool/commit/865ab873f4d9de4e4408df9219cd1c284ac2c497))

## [4.371.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.371.0...gridfinity-layout-tool-v4.371.1) (2026-08-06)


### Bug Fixes

* **community:** reachable support links on mobile, and no one-card shelves ([#3251](https://github.com/andymai/gridfinity-layout-tool/issues/3251)) ([c07fcb5](https://github.com/andymai/gridfinity-layout-tool/commit/c07fcb5cf1a29ac54c02f06e2aab327c4a524325))

## [4.371.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.370.2...gridfinity-layout-tool-v4.371.0) (2026-08-06)


### Features

* **community:** collapse the gallery toolbar to one control row ([#3249](https://github.com/andymai/gridfinity-layout-tool/issues/3249)) ([f0018c4](https://github.com/andymai/gridfinity-layout-tool/commit/f0018c471d5d1d11e0f140bbb03db548916e9cf6))

## [4.370.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.370.1...gridfinity-layout-tool-v4.370.2) (2026-08-06)


### Bug Fixes

* **designer:** give the wall-less tray a floor and a seatable foot ([#3244](https://github.com/andymai/gridfinity-layout-tool/issues/3244)) ([8e6de48](https://github.com/andymai/gridfinity-layout-tool/commit/8e6de48956499a2d70c102edc73cb3716839d036))

## [4.370.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.370.0...gridfinity-layout-tool-v4.370.1) (2026-08-06)


### Bug Fixes

* **deps:** advance the undici, brace-expansion and fast-uri pins ([#3245](https://github.com/andymai/gridfinity-layout-tool/issues/3245)) ([5cfff98](https://github.com/andymai/gridfinity-layout-tool/commit/5cfff98cfa7eaa61c648beb6bb877e045d291614))

## [4.370.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.369.0...gridfinity-layout-tool-v4.370.0) (2026-08-06)


### Features

* **community:** graduate the showcase to on-by-default, marked experimental ([#3243](https://github.com/andymai/gridfinity-layout-tool/issues/3243)) ([d1d5d6e](https://github.com/andymai/gridfinity-layout-tool/commit/d1d5d6eab9ff00c14b845479197f7874eb921ceb))

## [4.369.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.368.0...gridfinity-layout-tool-v4.369.0) (2026-08-05)


### Features

* **community:** rebuild the publish dialog as a two-column review ([#3241](https://github.com/andymai/gridfinity-layout-tool/issues/3241)) ([e362947](https://github.com/andymai/gridfinity-layout-tool/commit/e3629470c24cf33ad6e37d15ffa370bcc0990ccb))

## [4.368.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.367.1...gridfinity-layout-tool-v4.368.0) (2026-08-05)


### Features

* **community:** make Community a destination in the app, not a detour ([#3239](https://github.com/andymai/gridfinity-layout-tool/issues/3239)) ([43f90b4](https://github.com/andymai/gridfinity-layout-tool/commit/43f90b42b6c2ae0260e432f1eae5c3a0636831f5))

## [4.367.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.367.0...gridfinity-layout-tool-v4.367.1) (2026-08-05)


### Bug Fixes

* **baseplate:** turn stacked plates about the axis that keeps their sockets aligned ([#3237](https://github.com/andymai/gridfinity-layout-tool/issues/3237)) ([044d3db](https://github.com/andymai/gridfinity-layout-tool/commit/044d3db52a029d9a4ee6c6ad6cf4bc1cc205613a))

## [4.367.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.366.0...gridfinity-layout-tool-v4.367.0) (2026-08-05)


### Features

* **designer:** wall-less tray base and lid top-lip colours ([#3234](https://github.com/andymai/gridfinity-layout-tool/issues/3234)) ([c8519bf](https://github.com/andymai/gridfinity-layout-tool/commit/c8519bffe079481c464f0b0a2edcaa940cb3f846))

## [4.366.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.365.0...gridfinity-layout-tool-v4.366.0) (2026-08-05)


### Features

* **designer:** lid-compatible bottom for a normal bin ([#3232](https://github.com/andymai/gridfinity-layout-tool/issues/3232)) ([73132ca](https://github.com/andymai/gridfinity-layout-tool/commit/73132ca36b11cfa2d145bb1d1eecce3eb010769e))

## [4.365.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.364.0...gridfinity-layout-tool-v4.365.0) (2026-08-05)


### Features

* **community:** rebuild the publish flow as one review screen ([#3230](https://github.com/andymai/gridfinity-layout-tool/issues/3230)) ([4c12da5](https://github.com/andymai/gridfinity-layout-tool/commit/4c12da531aad3d5170794f1b79d6739cca8e9238))

## [4.364.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.363.5...gridfinity-layout-tool-v4.364.0) (2026-08-04)


### Features

* **baseplate:** let users draw custom split lines ([#3227](https://github.com/andymai/gridfinity-layout-tool/issues/3227)) ([31d70cf](https://github.com/andymai/gridfinity-layout-tool/commit/31d70cf4f709c499df6f6936e2c7c48eed8befb7))

## [4.363.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.363.4...gridfinity-layout-tool-v4.363.5) (2026-08-04)


### Bug Fixes

* **generation:** place label tabs against shifted dividers ([#3225](https://github.com/andymai/gridfinity-layout-tool/issues/3225)) ([cb046f4](https://github.com/andymai/gridfinity-layout-tool/commit/cb046f4fc2431e370a850175b6a76c38afc7468c))

## [4.363.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.363.3...gridfinity-layout-tool-v4.363.4) (2026-08-04)


### Bug Fixes

* **generation:** diagnose an empty kernel mesh instead of reporting a number ([#3219](https://github.com/andymai/gridfinity-layout-tool/issues/3219)) ([578a3a6](https://github.com/andymai/gridfinity-layout-tool/commit/578a3a6e561a9256d7167a5131f61d4573910184))

## [4.363.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.363.2...gridfinity-layout-tool-v4.363.3) (2026-08-04)


### Bug Fixes

* **drawer-shape:** centre a perimeter drawn larger than its grid ([#3217](https://github.com/andymai/gridfinity-layout-tool/issues/3217)) ([dac389c](https://github.com/andymai/gridfinity-layout-tool/commit/dac389c48cbaa122673596fbebf65495fc84c0af))

## [4.363.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.363.1...gridfinity-layout-tool-v4.363.2) (2026-08-04)


### Bug Fixes

* **baseplate:** reserve print-bed budget for the outline overhang ([#3215](https://github.com/andymai/gridfinity-layout-tool/issues/3215)) ([0492164](https://github.com/andymai/gridfinity-layout-tool/commit/04921644e8ba23302bf57daf3b86bbbd6bcb3858))

## [4.363.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.363.0...gridfinity-layout-tool-v4.363.1) (2026-08-04)


### Bug Fixes

* **baseplate:** frame split-piece outlines on the nominal extent ([#3213](https://github.com/andymai/gridfinity-layout-tool/issues/3213)) ([7255545](https://github.com/andymai/gridfinity-layout-tool/commit/725554521181d15ccbb12ac891a7ca952938815b))

## [4.363.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.362.0...gridfinity-layout-tool-v4.363.0) (2026-08-03)


### Features

* **community:** carry the gap-fit verdict into the detail view ([#3210](https://github.com/andymai/gridfinity-layout-tool/issues/3210)) ([ce1e1fd](https://github.com/andymai/gridfinity-layout-tool/commit/ce1e1fd7fcd95f9e7f42c748f26607c115948c0e))

## [4.362.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.361.0...gridfinity-layout-tool-v4.362.0) (2026-08-03)


### Features

* **community:** make featuring state its reason ([#3208](https://github.com/andymai/gridfinity-layout-tool/issues/3208)) ([c51edd3](https://github.com/andymai/gridfinity-layout-tool/commit/c51edd3e80febd97f2825ae67dbbcf0ad97b5891))

## [4.361.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.360.0...gridfinity-layout-tool-v4.361.0) (2026-08-03)


### Features

* **community:** repo-authored editorial collections ([#3205](https://github.com/andymai/gridfinity-layout-tool/issues/3205)) ([44be071](https://github.com/andymai/gridfinity-layout-tool/commit/44be0713ba097f9ea6afb926c587bf8d5b7605bc))

## [4.360.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.359.0...gridfinity-layout-tool-v4.360.0) (2026-08-03)


### Features

* **community:** make remix ancestry a navigable strip ([#3203](https://github.com/andymai/gridfinity-layout-tool/issues/3203)) ([226e255](https://github.com/andymai/gridfinity-layout-tool/commit/226e2551b2c6ce5d7754fcbfc4441cea4017df8c))

## [4.359.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.358.0...gridfinity-layout-tool-v4.359.0) (2026-08-03)


### Features

* **community:** derived author portrait on the filtered gallery ([#3201](https://github.com/andymai/gridfinity-layout-tool/issues/3201)) ([764096a](https://github.com/andymai/gridfinity-layout-tool/commit/764096aadd7e3df9a43bf06936a497768a88ecb5))

## [4.358.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.357.0...gridfinity-layout-tool-v4.358.0) (2026-08-03)


### Features

* **community:** show what a design costs to print, and say where that came from ([#3199](https://github.com/andymai/gridfinity-layout-tool/issues/3199)) ([c1d739c](https://github.com/andymai/gridfinity-layout-tool/commit/c1d739c3f2c1679f027126ca4db01ae5ea365a87))

## [4.357.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.356.0...gridfinity-layout-tool-v4.357.0) (2026-08-03)


### Features

* **community:** surface print counts across browsing ([#3195](https://github.com/andymai/gridfinity-layout-tool/issues/3195)) ([8105a6d](https://github.com/andymai/gridfinity-layout-tool/commit/8105a6d1856630c5ff932f3cc900e3b8db6e150c))

## [4.356.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.355.1...gridfinity-layout-tool-v4.356.0) (2026-08-03)


### Features

* **community:** show a design's prints and their derived summary ([#3191](https://github.com/andymai/gridfinity-layout-tool/issues/3191)) ([8ac591f](https://github.com/andymai/gridfinity-layout-tool/commit/8ac591f3374aca01fba6e6f1e98915d78b267c29))

## [4.355.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.355.0...gridfinity-layout-tool-v4.355.1) (2026-08-03)


### Bug Fixes

* **ci:** assert snapshots instead of rewriting them ([#3181](https://github.com/andymai/gridfinity-layout-tool/issues/3181)) ([#3185](https://github.com/andymai/gridfinity-layout-tool/issues/3185)) ([7ffe8e0](https://github.com/andymai/gridfinity-layout-tool/commit/7ffe8e088c5b7ed2a4d83380e5ec8c579db37d08))

## [4.355.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.354.1...gridfinity-layout-tool-v4.355.0) (2026-08-03)


### Features

* **community:** post and edit print reports from the detail view ([#3183](https://github.com/andymai/gridfinity-layout-tool/issues/3183)) ([c273619](https://github.com/andymai/gridfinity-layout-tool/commit/c2736191ee34fccc965b7f4d1b9715e1fee45966))

## [4.354.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.354.0...gridfinity-layout-tool-v4.354.1) (2026-08-03)


### Bug Fixes

* **bin-designer:** meet the wall rim square on u-shape cutouts ([#3173](https://github.com/andymai/gridfinity-layout-tool/issues/3173)) ([#3179](https://github.com/andymai/gridfinity-layout-tool/issues/3179)) ([d080539](https://github.com/andymai/gridfinity-layout-tool/commit/d08053951e34101259b168718cf5064ad2d3d709))

## [4.354.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.353.5...gridfinity-layout-tool-v4.354.0) (2026-08-03)


### Features

* **community:** print reports backend behind COMMUNITY_PRINTS_ENABLED ([#3178](https://github.com/andymai/gridfinity-layout-tool/issues/3178)) ([880a706](https://github.com/andymai/gridfinity-layout-tool/commit/880a70656408521374b6912584052d2b3118a9d6))

## [4.353.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.353.4...gridfinity-layout-tool-v4.353.5) (2026-08-03)


### Bug Fixes

* **design-system:** remove the duplicate focus outline on wrapper-based inputs ([#3176](https://github.com/andymai/gridfinity-layout-tool/issues/3176)) ([a8f1c71](https://github.com/andymai/gridfinity-layout-tool/commit/a8f1c7161b1e4aad9f2118cdf06d557592489359))

## [4.353.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.353.3...gridfinity-layout-tool-v4.353.4) (2026-08-03)


### Bug Fixes

* **drawer-shape:** keep the whole perimeter when the grid is shifted ([#3169](https://github.com/andymai/gridfinity-layout-tool/issues/3169), [#3170](https://github.com/andymai/gridfinity-layout-tool/issues/3170)) ([#3172](https://github.com/andymai/gridfinity-layout-tool/issues/3172)) ([696fb63](https://github.com/andymai/gridfinity-layout-tool/commit/696fb6376ffc036c1dc45c95a334ca60a14f8203))

## [4.353.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.353.2...gridfinity-layout-tool-v4.353.3) (2026-08-03)


### Bug Fixes

* **cutouts:** rotate a grouped selection as one rigid body ([#3171](https://github.com/andymai/gridfinity-layout-tool/issues/3171)) ([0c52809](https://github.com/andymai/gridfinity-layout-tool/commit/0c52809a00f2b08b8b6ae8dc2f196746f5188e30))

## [4.353.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.353.1...gridfinity-layout-tool-v4.353.2) (2026-08-02)


### Bug Fixes

* **baseplate:** keep shaped-plate seam connectors at every junction inside the perimeter ([#3163](https://github.com/andymai/gridfinity-layout-tool/issues/3163)) ([#3167](https://github.com/andymai/gridfinity-layout-tool/issues/3167)) ([2581b87](https://github.com/andymai/gridfinity-layout-tool/commit/2581b87d7d84394cbeeb73c1297c9ca735f88c9f))

## [4.353.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.353.0...gridfinity-layout-tool-v4.353.1) (2026-08-02)


### Bug Fixes

* **bin-designer:** keep the wall-cutout corner radius independent of bin height ([#3162](https://github.com/andymai/gridfinity-layout-tool/issues/3162)) ([#3164](https://github.com/andymai/gridfinity-layout-tool/issues/3164)) ([261a39e](https://github.com/andymai/gridfinity-layout-tool/commit/261a39e492274f8d63be5d2d0b3c35b62e19d803))

## [4.353.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.352.4...gridfinity-layout-tool-v4.353.0) (2026-08-02)


### Features

* **drawer-shape:** share the grid frame with the baseplate and add a manual grid shift ([#3157](https://github.com/andymai/gridfinity-layout-tool/issues/3157)) ([#3159](https://github.com/andymai/gridfinity-layout-tool/issues/3159)) ([ac34c34](https://github.com/andymai/gridfinity-layout-tool/commit/ac34c344335cd2923b3c2eed9798ee575ec64ffb))

## [4.352.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.352.3...gridfinity-layout-tool-v4.352.4) (2026-08-02)


### Bug Fixes

* **community:** harden publishing with audit fixes and a cutout-only launch gate ([#3160](https://github.com/andymai/gridfinity-layout-tool/issues/3160)) ([08e4b1a](https://github.com/andymai/gridfinity-layout-tool/commit/08e4b1add9572c13b2ae22678d0c4c04c775c7b5))

## [4.352.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.352.2...gridfinity-layout-tool-v4.352.3) (2026-08-02)


### Bug Fixes

* **baseplate:** register the perimeter re-base to the socket lattice ([#3149](https://github.com/andymai/gridfinity-layout-tool/issues/3149)) ([#3154](https://github.com/andymai/gridfinity-layout-tool/issues/3154)) ([a431b9c](https://github.com/andymai/gridfinity-layout-tool/commit/a431b9ceeba5e15dec7dbacc0de5da193fc16e46))

## [4.352.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.352.1...gridfinity-layout-tool-v4.352.2) (2026-08-02)


### Bug Fixes

* **drawer-shape:** close the implicit-mutation gaps around the custom perimeter ([#3149](https://github.com/andymai/gridfinity-layout-tool/issues/3149)) ([#3155](https://github.com/andymai/gridfinity-layout-tool/issues/3155)) ([9ba5fd5](https://github.com/andymai/gridfinity-layout-tool/commit/9ba5fd5b336bb256ba0bf5c5bbdf5ee5808d0b54))

## [4.352.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.352.0...gridfinity-layout-tool-v4.352.1) (2026-08-02)


### Bug Fixes

* **drawer-shape:** never change the custom perimeter implicitly ([#3149](https://github.com/andymai/gridfinity-layout-tool/issues/3149)) ([#3151](https://github.com/andymai/gridfinity-layout-tool/issues/3151)) ([3af0c7a](https://github.com/andymai/gridfinity-layout-tool/commit/3af0c7ad24a0822fd44ccd6eeeea1ac270087f38))

## [4.352.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.351.0...gridfinity-layout-tool-v4.352.0) (2026-08-02)


### Features

* **community:** discovery shelves, dimension filters, and find bins that fit ([#3150](https://github.com/andymai/gridfinity-layout-tool/issues/3150)) ([9c89484](https://github.com/andymai/gridfinity-layout-tool/commit/9c8948438584335f4fa77390caa8641b285d8f21))

## [4.351.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.350.0...gridfinity-layout-tool-v4.351.0) (2026-08-02)


### Features

* **baseplate:** share a tower between opposite rounded-corner tiles ([#3134](https://github.com/andymai/gridfinity-layout-tool/issues/3134)) ([c41e842](https://github.com/andymai/gridfinity-layout-tool/commit/c41e84231c832b786c09e56ab238f7802443e02f))

## [4.350.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.349.1...gridfinity-layout-tool-v4.350.0) (2026-08-02)


### Features

* **community:** mine view with owner stats, visit digest, and milestones ([#3139](https://github.com/andymai/gridfinity-layout-tool/issues/3139)) ([6ac6935](https://github.com/andymai/gridfinity-layout-tool/commit/6ac6935afb75efb8c971ac131507ef466e5577c7))

## [4.349.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.349.0...gridfinity-layout-tool-v4.349.1) (2026-08-02)


### Bug Fixes

* **baseplate:** show the corner-radius control while stacking ([#3131](https://github.com/andymai/gridfinity-layout-tool/issues/3131)) ([4fa1a57](https://github.com/andymai/gridfinity-layout-tool/commit/4fa1a575bc95717e8b823c01cccccf79d6314306))

## [4.349.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.348.0...gridfinity-layout-tool-v4.349.0) (2026-08-02)


### Features

* **baseplate:** support vertical stacking with a custom perimeter ([#3113](https://github.com/andymai/gridfinity-layout-tool/issues/3113)) ([#3128](https://github.com/andymai/gridfinity-layout-tool/issues/3128)) ([719f0aa](https://github.com/andymai/gridfinity-layout-tool/commit/719f0aa50543d411ab543ba3b551db9535316a71))

## [4.348.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.347.3...gridfinity-layout-tool-v4.348.0) (2026-08-02)


### Features

* **community:** likes, reports with auto-hide, print counts, and discovery ([#3127](https://github.com/andymai/gridfinity-layout-tool/issues/3127)) ([eeb32bf](https://github.com/andymai/gridfinity-layout-tool/commit/eeb32bfc37f8b64d0c94c0fd664eaa4b86c8bf56))

## [4.347.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.347.2...gridfinity-layout-tool-v4.347.3) (2026-08-02)


### Bug Fixes

* **baseplate:** keep a cheap preview for shaped plates ([#3111](https://github.com/andymai/gridfinity-layout-tool/issues/3111)) ([#3125](https://github.com/andymai/gridfinity-layout-tool/issues/3125)) ([ba2604c](https://github.com/andymai/gridfinity-layout-tool/commit/ba2604ca7e8f6782843177ba09337b1bfef101c0))

## [4.347.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.347.1...gridfinity-layout-tool-v4.347.2) (2026-08-02)


### Bug Fixes

* **baseplate:** centre the socket/seam grid on the custom-perimeter bbox ([#3108](https://github.com/andymai/gridfinity-layout-tool/issues/3108), [#3109](https://github.com/andymai/gridfinity-layout-tool/issues/3109)) ([#3123](https://github.com/andymai/gridfinity-layout-tool/issues/3123)) ([6a9bbf6](https://github.com/andymai/gridfinity-layout-tool/commit/6a9bbf6a71e0fac6bb53d7fceb070ac7f7184970))

## [4.347.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.347.0...gridfinity-layout-tool-v4.347.1) (2026-08-02)


### Bug Fixes

* **layout-editor:** render and preserve oversize custom perimeters ([#3107](https://github.com/andymai/gridfinity-layout-tool/issues/3107), [#3114](https://github.com/andymai/gridfinity-layout-tool/issues/3114)) ([#3121](https://github.com/andymai/gridfinity-layout-tool/issues/3121)) ([54e1150](https://github.com/andymai/gridfinity-layout-tool/commit/54e1150596f792d929bc2394ab7a073831aa662c))

## [4.347.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.346.0...gridfinity-layout-tool-v4.347.0) (2026-08-02)


### Features

* **community:** public route for browsing the community showcase ([#3119](https://github.com/andymai/gridfinity-layout-tool/issues/3119)) ([d0287fb](https://github.com/andymai/gridfinity-layout-tool/commit/d0287fbb5a825d0c11d620bb95095a5844528162))

## [4.346.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.345.0...gridfinity-layout-tool-v4.346.0) (2026-08-02)


### Features

* **community:** browsable gallery with detail view and remix ([#3116](https://github.com/andymai/gridfinity-layout-tool/issues/3116)) ([174a952](https://github.com/andymai/gridfinity-layout-tool/commit/174a9523ded5cd4bef9c572b7a6efd1d38e9f17a))

## [4.345.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.344.2...gridfinity-layout-tool-v4.345.0) (2026-08-02)


### Features

* **community:** publish flow for sharing bin designs ([#3104](https://github.com/andymai/gridfinity-layout-tool/issues/3104)) ([c810b44](https://github.com/andymai/gridfinity-layout-tool/commit/c810b4436b01551d660f9ab0100fcd8665d7105d))

## [4.344.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.344.1...gridfinity-layout-tool-v4.344.2) (2026-08-02)


### Bug Fixes

* **baseplate:** frame library thumbnails on the Y pitch for non-square grids ([#3105](https://github.com/andymai/gridfinity-layout-tool/issues/3105)) ([63fb134](https://github.com/andymai/gridfinity-layout-tool/commit/63fb134acdd73950f85fb7f58cad051d16ca0f21))
* **bin-designer:** thread the Y pitch into axis labels and preset framing ([#3106](https://github.com/andymai/gridfinity-layout-tool/issues/3106)) ([1e946a7](https://github.com/andymai/gridfinity-layout-tool/commit/1e946a75124f9d18325b61d2b5bf76602dcb54a6))

## [4.344.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.344.0...gridfinity-layout-tool-v4.344.1) (2026-08-02)


### Bug Fixes

* **baseplate:** size preview overlays on the Y pitch for non-square grids ([#3102](https://github.com/andymai/gridfinity-layout-tool/issues/3102)) ([b194935](https://github.com/andymai/gridfinity-layout-tool/commit/b1949352c164ec540c87b28a838b608ba73f0e64))

## [4.344.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.343.0...gridfinity-layout-tool-v4.344.0) (2026-08-02)


### Features

* **drawer-shape:** let pen-editor points exceed the grid, auto-growing the drawer ([#3092](https://github.com/andymai/gridfinity-layout-tool/issues/3092)) ([#3100](https://github.com/andymai/gridfinity-layout-tool/issues/3100)) ([8a93362](https://github.com/andymai/gridfinity-layout-tool/commit/8a93362a1bb69c31a2e822523dad1525f91b0f3f))

## [4.343.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.342.3...gridfinity-layout-tool-v4.343.0) (2026-08-02)


### Features

* **community:** backend foundation for publishing bin designs ([#3098](https://github.com/andymai/gridfinity-layout-tool/issues/3098)) ([3ea8740](https://github.com/andymai/gridfinity-layout-tool/commit/3ea8740e118255869e48ad37f9198469876e881f))

## [4.342.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.342.2...gridfinity-layout-tool-v4.342.3) (2026-08-01)


### Bug Fixes

* **baseplate:** collapse split pieces on the Y pitch for non-square grids ([#3089](https://github.com/andymai/gridfinity-layout-tool/issues/3089)) ([#3093](https://github.com/andymai/gridfinity-layout-tool/issues/3093)) ([92ccd67](https://github.com/andymai/gridfinity-layout-tool/commit/92ccd67a00cb65bfd7af0f3494e153f0a20c49ea))

## [4.342.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.342.1...gridfinity-layout-tool-v4.342.2) (2026-08-01)


### Bug Fixes

* **drawer-shape:** show pen-editor corner radius to 2 decimals ([#3090](https://github.com/andymai/gridfinity-layout-tool/issues/3090)) ([#3094](https://github.com/andymai/gridfinity-layout-tool/issues/3094)) ([05070c7](https://github.com/andymai/gridfinity-layout-tool/commit/05070c780d9fcbba817391b3b5cfce5d1c760640))

## [4.342.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.342.0...gridfinity-layout-tool-v4.342.1) (2026-08-01)


### Bug Fixes

* **baseplate:** offer split-into-pieces for STEP export ([#3088](https://github.com/andymai/gridfinity-layout-tool/issues/3088)) ([#3091](https://github.com/andymai/gridfinity-layout-tool/issues/3091)) ([a562881](https://github.com/andymai/gridfinity-layout-tool/commit/a5628813fb9ecdad3cf44ea3bf2df422ad13b052))

## [4.342.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.341.0...gridfinity-layout-tool-v4.342.0) (2026-08-01)


### Features

* **drawer-shape:** import a drawer perimeter from SVG or DXF ([#3085](https://github.com/andymai/gridfinity-layout-tool/issues/3085)) ([9abf72b](https://github.com/andymai/gridfinity-layout-tool/commit/9abf72b1a19746aa67ee36392a637ba79fa7c943))

## [4.341.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.340.4...gridfinity-layout-tool-v4.341.0) (2026-08-01)


### Features

* **drawer-shape:** round each corner to its own radius ([#3082](https://github.com/andymai/gridfinity-layout-tool/issues/3082)) ([24b3e33](https://github.com/andymai/gridfinity-layout-tool/commit/24b3e33a5a470fb03da913f11ecc7d630cae7d28)), closes [#3054](https://github.com/andymai/gridfinity-layout-tool/issues/3054)

## [4.340.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.340.3...gridfinity-layout-tool-v4.340.4) (2026-08-01)


### Bug Fixes

* **bin-designer:** make lid thickness control the tray floor, stack imports by size ([#3078](https://github.com/andymai/gridfinity-layout-tool/issues/3078)) ([fae5c58](https://github.com/andymai/gridfinity-layout-tool/commit/fae5c58cfb93f6a5382a1bd5aa4926cfb11e0fd4))

## [4.340.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.340.2...gridfinity-layout-tool-v4.340.3) (2026-08-01)


### Bug Fixes

* **layout-export:** export each bin's own geometry, and split oversized bins ([#3076](https://github.com/andymai/gridfinity-layout-tool/issues/3076)) ([c000a29](https://github.com/andymai/gridfinity-layout-tool/commit/c000a29661f49d2d87792fbc9944df233f62b492))

## [4.340.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.340.1...gridfinity-layout-tool-v4.340.2) (2026-08-01)


### Bug Fixes

* **design-linking:** derive the half-unit foot edge from where the bin sits ([#3077](https://github.com/andymai/gridfinity-layout-tool/issues/3077)) ([c2600cf](https://github.com/andymai/gridfinity-layout-tool/commit/c2600cf0bf524396aead8a70850da79d67d053f6))

## [4.340.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.340.0...gridfinity-layout-tool-v4.340.1) (2026-08-01)


### Bug Fixes

* **drawer-shape:** re-frame the pen canvas on resize, release space-pan on blur ([#3068](https://github.com/andymai/gridfinity-layout-tool/issues/3068)) ([e325ce5](https://github.com/andymai/gridfinity-layout-tool/commit/e325ce5514c506211fcb1321822296cb6bdb3254))

## [4.340.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.339.0...gridfinity-layout-tool-v4.340.0) (2026-08-01)


### Features

* **drawer-shape:** draw a freeform drawer perimeter, with rounded corners ([#3065](https://github.com/andymai/gridfinity-layout-tool/issues/3065)) ([a89756f](https://github.com/andymai/gridfinity-layout-tool/commit/a89756f60efc3c5b980e452943e5cdcbadd96f12))

## [4.339.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.338.1...gridfinity-layout-tool-v4.339.0) (2026-08-01)


### Features

* **baseplate:** fit whole cells to a custom perimeter ([#3064](https://github.com/andymai/gridfinity-layout-tool/issues/3064)) ([c9c3751](https://github.com/andymai/gridfinity-layout-tool/commit/c9c3751f308f6eaa78e52f806ad2fb15018a67f1))

## [4.338.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.338.0...gridfinity-layout-tool-v4.338.1) (2026-08-01)


### Bug Fixes

* **bin-designer:** keep a typed cutout size instead of truncating it to the bin ([#3062](https://github.com/andymai/gridfinity-layout-tool/issues/3062)) ([ed15276](https://github.com/andymai/gridfinity-layout-tool/commit/ed1527654e370823b7dfcfcee9adc4b2a8da20df))

## [4.338.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.337.1...gridfinity-layout-tool-v4.338.0) (2026-08-01)


### Features

* **bin-designer:** add the cutout shape list ([#3059](https://github.com/andymai/gridfinity-layout-tool/issues/3059)) ([61601c3](https://github.com/andymai/gridfinity-layout-tool/commit/61601c3841100e533c14b56f75f8280458fc29f9))

## [4.337.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.337.0...gridfinity-layout-tool-v4.337.1) (2026-08-01)


### Bug Fixes

* **bin-designer:** make cutout z-order and hide actually do something ([#3057](https://github.com/andymai/gridfinity-layout-tool/issues/3057)) ([b31a624](https://github.com/andymai/gridfinity-layout-tool/commit/b31a6241225c03e3a30784d3ee3fad232c0acdca))

## [4.337.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.336.1...gridfinity-layout-tool-v4.337.0) (2026-08-01)


### Features

* **bin-designer:** show assembled height so you can check drawer clearance ([#3055](https://github.com/andymai/gridfinity-layout-tool/issues/3055)) ([1da5f7c](https://github.com/andymai/gridfinity-layout-tool/commit/1da5f7cce1a8207e8adad4a6ef8fa439286c03ac)), closes [#3037](https://github.com/andymai/gridfinity-layout-tool/issues/3037)

## [4.336.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.336.0...gridfinity-layout-tool-v4.336.1) (2026-07-31)


### Bug Fixes

* **generation:** follow the overhang when placing lid retention magnets ([#3048](https://github.com/andymai/gridfinity-layout-tool/issues/3048)) ([#3051](https://github.com/andymai/gridfinity-layout-tool/issues/3051)) ([09966e5](https://github.com/andymai/gridfinity-layout-tool/commit/09966e5538f795c3632f54ee476a2c5dd315224c))

## [4.336.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.335.0...gridfinity-layout-tool-v4.336.0) (2026-07-31)


### Features

* **scan:** enter the reference card's measured size ([#3038](https://github.com/andymai/gridfinity-layout-tool/issues/3038)) ([#3047](https://github.com/andymai/gridfinity-layout-tool/issues/3047)) ([4633e3d](https://github.com/andymai/gridfinity-layout-tool/commit/4633e3d550da93830b45078aae37c950cfd51d4d))

## [4.335.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.334.1...gridfinity-layout-tool-v4.335.0) (2026-07-31)


### Features

* **bin-designer:** choose which wall the finger scoop rises to ([#3039](https://github.com/andymai/gridfinity-layout-tool/issues/3039)) ([#3044](https://github.com/andymai/gridfinity-layout-tool/issues/3044)) ([2ec564c](https://github.com/andymai/gridfinity-layout-tool/commit/2ec564cde97b5a772a49ed04a278427b14539a1f))

## [4.334.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.334.0...gridfinity-layout-tool-v4.334.1) (2026-07-31)


### Bug Fixes

* **generation:** time out a worker init that never reports ready ([#3035](https://github.com/andymai/gridfinity-layout-tool/issues/3035)) ([#3043](https://github.com/andymai/gridfinity-layout-tool/issues/3043)) ([0ea1e34](https://github.com/andymai/gridfinity-layout-tool/commit/0ea1e34e7b84e99f4aa6d6105625a08c50a481a5))

## [4.334.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.333.0...gridfinity-layout-tool-v4.334.0) (2026-07-31)


### Features

* **bin-designer:** show the taper band in the cutout editor ([#3034](https://github.com/andymai/gridfinity-layout-tool/issues/3034)) ([531b13b](https://github.com/andymai/gridfinity-layout-tool/commit/531b13b2135ab1c2ea7a5f62d3cac84dbcc8a911))


### Bug Fixes

* **design-linking:** accept a rotated linked design, and let Cancel stick ([#3041](https://github.com/andymai/gridfinity-layout-tool/issues/3041)) ([36395af](https://github.com/andymai/gridfinity-layout-tool/commit/36395af1a665d75222c3e31d2363ae562f747779))

## [4.333.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.332.2...gridfinity-layout-tool-v4.333.0) (2026-07-31)


### Features

* **generation:** outer-wall taper on solid (cutout) bins ([#3032](https://github.com/andymai/gridfinity-layout-tool/issues/3032)) ([af7dd04](https://github.com/andymai/gridfinity-layout-tool/commit/af7dd04a998e75674238e624d767842fbd706e6a))

## [4.332.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.332.1...gridfinity-layout-tool-v4.332.2) (2026-07-31)


### Performance

* **rate-limit:** collapse the sliding window into one atomic Lua call ([#3022](https://github.com/andymai/gridfinity-layout-tool/issues/3022)) ([9901991](https://github.com/andymai/gridfinity-layout-tool/commit/9901991fe9b6fe8ffdbee004ad3a507ce6541a8c))

## [4.332.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.332.0...gridfinity-layout-tool-v4.332.1) (2026-07-30)


### Bug Fixes

* print fit-sample coupon labels on a 0.4mm nozzle (connector + label-plate) ([#3019](https://github.com/andymai/gridfinity-layout-tool/issues/3019)) ([0618a07](https://github.com/andymai/gridfinity-layout-tool/commit/0618a071dc48d12892cbc685d50a301eccd4f4c4))

## [4.332.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.331.1...gridfinity-layout-tool-v4.332.0) (2026-07-30)


### Features

* support the wall taper on multi-compartment bins ([#3017](https://github.com/andymai/gridfinity-layout-tool/issues/3017)) ([#3021](https://github.com/andymai/gridfinity-layout-tool/issues/3021)) ([c499894](https://github.com/andymai/gridfinity-layout-tool/commit/c49989464cff3cea2df3fdc442e605c7dfbd6ffd))

## [4.331.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.331.0...gridfinity-layout-tool-v4.331.1) (2026-07-30)


### Bug Fixes

* let overhang feet coexist with a wall flare ([#2933](https://github.com/andymai/gridfinity-layout-tool/issues/2933)) ([#3018](https://github.com/andymai/gridfinity-layout-tool/issues/3018)) ([c4a0500](https://github.com/andymai/gridfinity-layout-tool/commit/c4a0500b6c4e6e1b5ee3722d2957807682dad753))

## [4.331.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.330.0...gridfinity-layout-tool-v4.331.0) (2026-07-30)


### Features

* add wall flare on top of bin overhang ([#2933](https://github.com/andymai/gridfinity-layout-tool/issues/2933)) ([#3015](https://github.com/andymai/gridfinity-layout-tool/issues/3015)) ([435c898](https://github.com/andymai/gridfinity-layout-tool/commit/435c8981d520b7f4dcd770e05ad0f45726dce7cd))

## [4.330.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.329.7...gridfinity-layout-tool-v4.330.0) (2026-07-30)


### Features

* **bin-designer:** optional raised lip on label tabs ([#2971](https://github.com/andymai/gridfinity-layout-tool/issues/2971)) ([#3012](https://github.com/andymai/gridfinity-layout-tool/issues/3012)) ([7be22fc](https://github.com/andymai/gridfinity-layout-tool/commit/7be22fce83763cda39dabd0c75166f86b1ded092))

## [4.329.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.329.6...gridfinity-layout-tool-v4.329.7) (2026-07-30)


### Bug Fixes

* **ml-telemetry:** expire every aggregate with a sliding TTL ([#3008](https://github.com/andymai/gridfinity-layout-tool/issues/3008)) ([82c30c2](https://github.com/andymai/gridfinity-layout-tool/commit/82c30c24b6bf52d326eaddea206786f7bef58a32))

## [4.329.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.329.5...gridfinity-layout-tool-v4.329.6) (2026-07-30)


### Bug Fixes

* **lint:** ignore git worktree directories ([#3009](https://github.com/andymai/gridfinity-layout-tool/issues/3009)) ([cfd03f0](https://github.com/andymai/gridfinity-layout-tool/commit/cfd03f09682a6acf57944eca97209620dd026db7))

## [4.329.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.329.4...gridfinity-layout-tool-v4.329.5) (2026-07-30)


### Bug Fixes

* **deps:** patch brepjs to dispose intersectCurves' bounding boxes ([#2985](https://github.com/andymai/gridfinity-layout-tool/issues/2985)) ([#3006](https://github.com/andymai/gridfinity-layout-tool/issues/3006)) ([f814d90](https://github.com/andymai/gridfinity-layout-tool/commit/f814d9019627ea2bf4587c145443939048871d0e))

## [4.329.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.329.3...gridfinity-layout-tool-v4.329.4) (2026-07-30)


### Bug Fixes

* **cqrs:** derive baseplate connectorStyle enum from one source ([#2982](https://github.com/andymai/gridfinity-layout-tool/issues/2982)) ([#2990](https://github.com/andymai/gridfinity-layout-tool/issues/2990)) ([8c0978a](https://github.com/andymai/gridfinity-layout-tool/commit/8c0978a4c5c58dfdaf0a803843d5c3d6d4ca66e9))

## [4.329.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.329.2...gridfinity-layout-tool-v4.329.3) (2026-07-30)

### Bug Fixes

- **baseplate:** bias split planner toward fewer pieces ([#2988](https://github.com/andymai/gridfinity-layout-tool/issues/2988)) ([#2996](https://github.com/andymai/gridfinity-layout-tool/issues/2996)) ([5c5a5c9](https://github.com/andymai/gridfinity-layout-tool/commit/5c5a5c9a720c042bfabd08e5718fa0d3face1380))
- **deps:** eliminate brace-expansion@1.x / minimatch@3 from the tree ([#2974](https://github.com/andymai/gridfinity-layout-tool/issues/2974)) ([#3000](https://github.com/andymai/gridfinity-layout-tool/issues/3000)) ([4edecdb](https://github.com/andymai/gridfinity-layout-tool/commit/4edecdb1ef8987dffae209f2d94426c383a91fe5))
- **staging:** flip rotate button on the visually top row, not the bottom ([#2979](https://github.com/andymai/gridfinity-layout-tool/issues/2979)) ([#2992](https://github.com/andymai/gridfinity-layout-tool/issues/2992)) ([6660f91](https://github.com/andymai/gridfinity-layout-tool/commit/6660f911d5c2d0683e46af6666ceb4f4004c296b))

## [4.329.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.329.1...gridfinity-layout-tool-v4.329.2) (2026-07-30)

### Bug Fixes

- **cqrs:** stop the v2 type extractors collapsing to never ([#2975](https://github.com/andymai/gridfinity-layout-tool/issues/2975)) ([3317f54](https://github.com/andymai/gridfinity-layout-tool/commit/3317f543ad2b76d8cf9160b3c17aa95b52dcae0f))

## [4.329.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.329.0...gridfinity-layout-tool-v4.329.1) (2026-07-30)

### Bug Fixes

- **bin-designer:** stop the wall-pattern selector claiming walls it doesn't pattern ([#2969](https://github.com/andymai/gridfinity-layout-tool/issues/2969)) ([0501662](https://github.com/andymai/gridfinity-layout-tool/commit/05016620fb5c2eca689edb10bd400d899cc929a6))

## [4.329.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.328.4...gridfinity-layout-tool-v4.329.0) (2026-07-30)

### Features

- **bin-designer:** apply wall patterns to selected walls only ([#2967](https://github.com/andymai/gridfinity-layout-tool/issues/2967)) ([524ab93](https://github.com/andymai/gridfinity-layout-tool/commit/524ab933d858d1e52bc39f8d691e9db5117c6d83))

## [4.328.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.328.3...gridfinity-layout-tool-v4.328.4) (2026-07-29)

### Bug Fixes

- **deps:** upgrade brace-expansion to 1.1.17 (CVE-2026-14257) ([#2964](https://github.com/andymai/gridfinity-layout-tool/issues/2964)) ([6735b2c](https://github.com/andymai/gridfinity-layout-tool/commit/6735b2c5989ed3bf981d5d4c9a95d776de531d18))

## [4.328.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.328.2...gridfinity-layout-tool-v4.328.3) (2026-07-29)

### Performance

- **sync-admin:** cut index-read cost from ~54s to ~2s ([#2962](https://github.com/andymai/gridfinity-layout-tool/issues/2962)) ([ab1a7d0](https://github.com/andymai/gridfinity-layout-tool/commit/ab1a7d037aa5f86b644ba5000fac13e36e6a8841))

## [4.328.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.328.1...gridfinity-layout-tool-v4.328.2) (2026-07-29)

### Bug Fixes

- **sync-admin:** keep findings when a re-verify fetch fails ([#2960](https://github.com/andymai/gridfinity-layout-tool/issues/2960)) ([f15db55](https://github.com/andymai/gridfinity-layout-tool/commit/f15db55890029cde63078d1a2d8e86800fbf538f))

## [4.328.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.328.0...gridfinity-layout-tool-v4.328.1) (2026-07-29)

### Bug Fixes

- **sync-admin:** stop reporting mid-scan writes as integrity errors ([#2958](https://github.com/andymai/gridfinity-layout-tool/issues/2958)) ([4346984](https://github.com/andymai/gridfinity-layout-tool/commit/43469846fe9330b3f8c30017e18134b60452c352))

## [4.328.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.327.0...gridfinity-layout-tool-v4.328.0) (2026-07-29)

### Features

- **settings:** raise the print bed size cap to 3000mm ([#2953](https://github.com/andymai/gridfinity-layout-tool/issues/2953)) ([d0764c0](https://github.com/andymai/gridfinity-layout-tool/commit/d0764c0bfbdbfd48f317061a2c693fa849b5ae96))

## [4.327.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.326.1...gridfinity-layout-tool-v4.327.0) (2026-07-28)

### Features

- **bin-designer:** compact the overhang panel and draw the taper profiles ([#2950](https://github.com/andymai/gridfinity-layout-tool/issues/2950)) ([2b0f7ee](https://github.com/andymai/gridfinity-layout-tool/commit/2b0f7ee2b19691a2c60d92feea691114169352af))

## [4.326.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.326.0...gridfinity-layout-tool-v4.326.1) (2026-07-28)

### Bug Fixes

- **generation:** stop the fillet taper cavity breaching the wall ([#2948](https://github.com/andymai/gridfinity-layout-tool/issues/2948)) ([6b480ab](https://github.com/andymai/gridfinity-layout-tool/commit/6b480ab78fc02db1d9ad975088473950d74bce7d))

## [4.326.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.325.3...gridfinity-layout-tool-v4.326.0) (2026-07-28)

### Features

- **generation:** add drawer-fit wall taper for curved bins ([#2933](https://github.com/andymai/gridfinity-layout-tool/issues/2933)) ([1e64c59](https://github.com/andymai/gridfinity-layout-tool/commit/1e64c59a4320b02eba9a4223f80cf3fd28baae43))

## [4.325.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.325.2...gridfinity-layout-tool-v4.325.3) (2026-07-28)

### Bug Fixes

- **generation:** clip dividers under a spanning label shelf ([#2943](https://github.com/andymai/gridfinity-layout-tool/issues/2943)) ([26db433](https://github.com/andymai/gridfinity-layout-tool/commit/26db433f1e1b9ba89e8cd81ee78f3ee91266d0d4))

## [4.325.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.325.1...gridfinity-layout-tool-v4.325.2) (2026-07-28)

### Bug Fixes

- **shortcuts:** scope layout keyboard shortcuts to the layout route ([#2941](https://github.com/andymai/gridfinity-layout-tool/issues/2941)) ([f8e0e3c](https://github.com/andymai/gridfinity-layout-tool/commit/f8e0e3c7f3144a9a5c8a76e6a16f656f4bc47407))

## [4.325.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.325.0...gridfinity-layout-tool-v4.325.1) (2026-07-28)

### Performance

- **generation:** cut kumiko wall pattern generation by up to 55% ([#2939](https://github.com/andymai/gridfinity-layout-tool/issues/2939)) ([4019bfc](https://github.com/andymai/gridfinity-layout-tool/commit/4019bfc72efd7189f5fa4232cf2cefa0c51b0812))

## [4.325.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.324.0...gridfinity-layout-tool-v4.325.0) (2026-07-28)

### Features

- **bin-designer:** allow lid text on lip-only stack tops ([#2936](https://github.com/andymai/gridfinity-layout-tool/issues/2936)) ([db6ee89](https://github.com/andymai/gridfinity-layout-tool/commit/db6ee896447815e93e51c089adc90f07d695cd97))

## [4.324.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.323.5...gridfinity-layout-tool-v4.324.0) (2026-07-28)

### Features

- **bin-designer:** add stacking-lip-only option for stackable lids ([#2934](https://github.com/andymai/gridfinity-layout-tool/issues/2934)) ([1627b43](https://github.com/andymai/gridfinity-layout-tool/commit/1627b431be6f842a2b241a3397b52aa824175a2d))

## [4.323.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.323.4...gridfinity-layout-tool-v4.323.5) (2026-07-28)

### Bug Fixes

- **generation:** stop lid magnet pads punching through the bin corner ([#2931](https://github.com/andymai/gridfinity-layout-tool/issues/2931)) ([6e70b14](https://github.com/andymai/gridfinity-layout-tool/commit/6e70b149bdfbeeaaee2d22ac4a733ebdeeb82ea5))

## [4.323.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.323.3...gridfinity-layout-tool-v4.323.4) (2026-07-28)

### Bug Fixes

- **bin-designer:** validate cutout placement by outline, not bounding box ([#2927](https://github.com/andymai/gridfinity-layout-tool/issues/2927)) ([17826d9](https://github.com/andymai/gridfinity-layout-tool/commit/17826d9513e20f2f0ce3387f8ff9dffdb0b7fa6b))

## [4.323.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.323.2...gridfinity-layout-tool-v4.323.3) (2026-07-28)

### Bug Fixes

- **deps:** drop vulnerable brace-expansion@2.1.2 via minimatch@10 ([#2924](https://github.com/andymai/gridfinity-layout-tool/issues/2924)) ([0faa3e5](https://github.com/andymai/gridfinity-layout-tool/commit/0faa3e5fd058c3dfaded65ccd1c394ace478bbfe))

## [4.323.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.323.1...gridfinity-layout-tool-v4.323.2) (2026-07-28)

### Bug Fixes

- **security:** stop suppressing real brace-expansion CVE findings ([#2921](https://github.com/andymai/gridfinity-layout-tool/issues/2921)) ([44b306e](https://github.com/andymai/gridfinity-layout-tool/commit/44b306e6be595f1375f53a50430ae4fae25ba0ca))

## [4.323.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.323.0...gridfinity-layout-tool-v4.323.1) (2026-07-28)

### Bug Fixes

- **deps:** patch js-yaml and brace-expansion DoS advisories ([#2919](https://github.com/andymai/gridfinity-layout-tool/issues/2919)) ([76599c2](https://github.com/andymai/gridfinity-layout-tool/commit/76599c242af9bee3c125918ef62127bb29014309))

## [4.323.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.322.1...gridfinity-layout-tool-v4.323.0) (2026-07-28)

### Features

- **bin-designer:** allow a 1u height in spacer mode ([#2917](https://github.com/andymai/gridfinity-layout-tool/issues/2917)) ([4d5c33c](https://github.com/andymai/gridfinity-layout-tool/commit/4d5c33c3caaa694ffec552752ad9e909d0545aae))

## [4.322.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.322.0...gridfinity-layout-tool-v4.322.1) (2026-07-27)

### Bug Fixes

- **bin-designer:** ship a label plate for every socket, not every compartment ([#2914](https://github.com/andymai/gridfinity-layout-tool/issues/2914)) ([028bb94](https://github.com/andymai/gridfinity-layout-tool/commit/028bb94b8150e5be3420de552e60b8a28e1729d4))

## [4.322.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.321.0...gridfinity-layout-tool-v4.322.0) (2026-07-27)

### Features

- **bin-designer:** render swappable label plates in the 3D preview ([#2912](https://github.com/andymai/gridfinity-layout-tool/issues/2912)) ([2f1bc25](https://github.com/andymai/gridfinity-layout-tool/commit/2f1bc25de9f7cc3b77a568bd8418264ef7088f5a))

## [4.321.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.320.0...gridfinity-layout-tool-v4.321.0) (2026-07-27)

### Features

- **bin-designer:** span label tabs across the full bin width ([#2909](https://github.com/andymai/gridfinity-layout-tool/issues/2909)) ([b604262](https://github.com/andymai/gridfinity-layout-tool/commit/b60426271e080069495bd695cd8efa027a686d80))

## [4.320.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.319.2...gridfinity-layout-tool-v4.320.0) (2026-07-27)

### Features

- **bin-designer:** align, distribute and batch-edit cutouts ([#2907](https://github.com/andymai/gridfinity-layout-tool/issues/2907)) ([a07ff80](https://github.com/andymai/gridfinity-layout-tool/commit/a07ff80c38e6a8d7c285f2fbfe4b74ea4a1aa852))

## [4.319.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.319.1...gridfinity-layout-tool-v4.319.2) (2026-07-27)

### Bug Fixes

- **cloud-share:** carry linked bin designs through share links ([#2904](https://github.com/andymai/gridfinity-layout-tool/issues/2904)) ([00c505f](https://github.com/andymai/gridfinity-layout-tool/commit/00c505f6aed325e725ec3115824ab360283d03ae))

## [4.319.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.319.0...gridfinity-layout-tool-v4.319.1) (2026-07-27)

### Bug Fixes

- **bin-designer:** persist pending design edits when leaving the designer ([#2903](https://github.com/andymai/gridfinity-layout-tool/issues/2903)) ([c4aeb66](https://github.com/andymai/gridfinity-layout-tool/commit/c4aeb66a760b668cbdeb09d51c9cc983ac494ce8))

## [4.319.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.318.0...gridfinity-layout-tool-v4.319.0) (2026-07-27)

### Features

- **bin-designer:** replace the plate icon dropdown with a visual grid picker ([#2888](https://github.com/andymai/gridfinity-layout-tool/issues/2888)) ([e1cc849](https://github.com/andymai/gridfinity-layout-tool/commit/e1cc8494e68de736ab35162c9e27eb13e48a0106))

## [4.318.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.317.0...gridfinity-layout-tool-v4.318.0) (2026-07-27)

### Features

- **bin-designer:** add 26 label plate icons across fasteners and tooling ([#2890](https://github.com/andymai/gridfinity-layout-tool/issues/2890)) ([952a35f](https://github.com/andymai/gridfinity-layout-tool/commit/952a35fc0f05cd656475e60124932d7a95455ec0))

## [4.317.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.316.2...gridfinity-layout-tool-v4.317.0) (2026-07-27)

### Features

- **generation:** source label plate icons from SVG paths ([#2886](https://github.com/andymai/gridfinity-layout-tool/issues/2886)) ([31f6e63](https://github.com/andymai/gridfinity-layout-tool/commit/31f6e63b65bea73c2a357a6f54f388255a9441bc))

## [4.316.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.316.1...gridfinity-layout-tool-v4.316.2) (2026-07-27)

### Performance

- **ci:** give the generators group 6 shards now that it is CPU-bound ([#2884](https://github.com/andymai/gridfinity-layout-tool/issues/2884)) ([e2e468d](https://github.com/andymai/gridfinity-layout-tool/commit/e2e468d13173aa08fa98722b97d705a38a1e4b5a))

## [4.316.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.316.0...gridfinity-layout-tool-v4.316.1) (2026-07-27)

### Performance

- **test:** split the export-integrity matrix per domain to unblock CI ([#2882](https://github.com/andymai/gridfinity-layout-tool/issues/2882)) ([1e59368](https://github.com/andymai/gridfinity-layout-tool/commit/1e59368e5f99b81623c964c77fb1a04be9d2e947))

## [4.316.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.315.0...gridfinity-layout-tool-v4.316.0) (2026-07-27)

### Features

- **baseplate:** cut key slots on all edges so split pieces are standard tiles ([#2875](https://github.com/andymai/gridfinity-layout-tool/issues/2875)) ([61badac](https://github.com/andymai/gridfinity-layout-tool/commit/61badac10dbb87f77facaa3a4c63fa9a0fd560cf))

## [4.315.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.314.0...gridfinity-layout-tool-v4.315.0) (2026-07-27)

### Features

- **bin-designer:** add a spacer mode so bins of different heights finish flush ([#2878](https://github.com/andymai/gridfinity-layout-tool/issues/2878)) ([4c2fc3b](https://github.com/andymai/gridfinity-layout-tool/commit/4c2fc3b499d8658caf92093de32bd0e384e69c76))

## [4.314.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.313.0...gridfinity-layout-tool-v4.314.0) (2026-07-27)

### Features

- **baseplate:** key the detached margin seam so rails lock on like the pieces do ([#2876](https://github.com/andymai/gridfinity-layout-tool/issues/2876)) ([c7d7a7b](https://github.com/andymai/gridfinity-layout-tool/commit/c7d7a7b156aa2fdf77f090642f9369ab70241508))

## [4.313.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.312.1...gridfinity-layout-tool-v4.313.0) (2026-07-27)

### Features

- **lid:** add edge retention magnets to stop large magnetic lids sagging ([#2853](https://github.com/andymai/gridfinity-layout-tool/issues/2853)) ([8d54b42](https://github.com/andymai/gridfinity-layout-tool/commit/8d54b42152d037d99190b80ac5ebff2999f367e7))

## [4.312.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.312.0...gridfinity-layout-tool-v4.312.1) (2026-07-27)

### Bug Fixes

- **generation:** keep wall pattern clear of corners on lip-less bins ([#2865](https://github.com/andymai/gridfinity-layout-tool/issues/2865)) ([#2870](https://github.com/andymai/gridfinity-layout-tool/issues/2870)) ([81b6420](https://github.com/andymai/gridfinity-layout-tool/commit/81b64208bb0300753f3512886cf6b45323ad1f14))

## [4.312.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.311.0...gridfinity-layout-tool-v4.312.0) (2026-07-27)

### Features

- **layout:** expand bins to fit the space around them ([#2871](https://github.com/andymai/gridfinity-layout-tool/issues/2871)) ([24ed520](https://github.com/andymai/gridfinity-layout-tool/commit/24ed520b2059d2d71645323c6d9b57f42da4413a))

## [4.311.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.310.1...gridfinity-layout-tool-v4.311.0) (2026-07-26)

### Features

- **layout:** per-placement bin overhang ([#2867](https://github.com/andymai/gridfinity-layout-tool/issues/2867)) ([0c34156](https://github.com/andymai/gridfinity-layout-tool/commit/0c341561f1c87da482174a22f437235c1bdcc15f))

## [4.310.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.310.0...gridfinity-layout-tool-v4.310.1) (2026-07-26)

### Bug Fixes

- **content:** correct max bin size, compartment grid, and magnet default ([#2863](https://github.com/andymai/gridfinity-layout-tool/issues/2863)) ([d487a88](https://github.com/andymai/gridfinity-layout-tool/commit/d487a8804fdb3655f2e12229ae6b01d7d549e815))

## [4.310.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.309.0...gridfinity-layout-tool-v4.310.0) (2026-07-26)

### Features

- **content:** add Korean (ko) SEO landing pages ([#2861](https://github.com/andymai/gridfinity-layout-tool/issues/2861)) ([11e72e9](https://github.com/andymai/gridfinity-layout-tool/commit/11e72e9883cfde7254b05a70cecc26cdf3f11002))

## [4.309.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.308.0...gridfinity-layout-tool-v4.309.0) (2026-07-26)

### Features

- **content:** add Czech (cs) SEO landing pages ([#2859](https://github.com/andymai/gridfinity-layout-tool/issues/2859)) ([f8bbf2f](https://github.com/andymai/gridfinity-layout-tool/commit/f8bbf2f0d81182a591a47e3189d77e2333019112))

## [4.308.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.307.0...gridfinity-layout-tool-v4.308.0) (2026-07-26)

### Features

- **content:** add Simplified Chinese (zh-CN) SEO landing pages ([#2857](https://github.com/andymai/gridfinity-layout-tool/issues/2857)) ([c9f282d](https://github.com/andymai/gridfinity-layout-tool/commit/c9f282daee33b62548a713f37871eeee670f66e3))

## [4.307.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.306.1...gridfinity-layout-tool-v4.307.0) (2026-07-26)

### Features

- **content:** add Polish (pl) SEO landing pages ([#2855](https://github.com/andymai/gridfinity-layout-tool/issues/2855)) ([6ec8fc3](https://github.com/andymai/gridfinity-layout-tool/commit/6ec8fc32b0289cd81141352b886de97d2ea1fe06))

## [4.306.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.306.0...gridfinity-layout-tool-v4.306.1) (2026-07-26)

### Bug Fixes

- **generation:** repair rotted **kernel-tests** diagnostics ([#2851](https://github.com/andymai/gridfinity-layout-tool/issues/2851)) ([b79957f](https://github.com/andymai/gridfinity-layout-tool/commit/b79957fa00c09994827a34a4fcd1dbb46fa14a8b))

## [4.306.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.305.0...gridfinity-layout-tool-v4.306.0) (2026-07-26)

### Features

- **i18n:** add Korean (ko) locale ([#2850](https://github.com/andymai/gridfinity-layout-tool/issues/2850)) ([41b1368](https://github.com/andymai/gridfinity-layout-tool/commit/41b1368c7a507cee36f7617dc004f1d289710ed1))

## [4.305.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.304.0...gridfinity-layout-tool-v4.305.0) (2026-07-26)

### Features

- **i18n:** add Czech (cs) locale ([#2848](https://github.com/andymai/gridfinity-layout-tool/issues/2848)) ([7accc33](https://github.com/andymai/gridfinity-layout-tool/commit/7accc3342663182d6237a8e07d4eec84ccd3547d))

## [4.304.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.303.0...gridfinity-layout-tool-v4.304.0) (2026-07-26)

### Features

- **i18n:** add Simplified Chinese (zh-CN) locale ([#2846](https://github.com/andymai/gridfinity-layout-tool/issues/2846)) ([37ce071](https://github.com/andymai/gridfinity-layout-tool/commit/37ce0719917ad6ec0a4e0ad3f193227b384bc905))

## [4.303.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.302.2...gridfinity-layout-tool-v4.303.0) (2026-07-26)

### Features

- **i18n:** add Polish (pl) locale ([#2840](https://github.com/andymai/gridfinity-layout-tool/issues/2840)) ([315263a](https://github.com/andymai/gridfinity-layout-tool/commit/315263ab8aae99c5c20c2c479345f41d95cd85aa))

## [4.302.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.302.1...gridfinity-layout-tool-v4.302.2) (2026-07-26)

### Performance

- **build:** make chunk hashes reproducible across builds ([#2842](https://github.com/andymai/gridfinity-layout-tool/issues/2842)) ([2525a63](https://github.com/andymai/gridfinity-layout-tool/commit/2525a63e8788065ccc4d967d83685098f8d28242))

## [4.302.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.302.0...gridfinity-layout-tool-v4.302.1) (2026-07-26)

### Performance

- **build:** serve ML model weights as fetched assets, not JS chunks ([#2839](https://github.com/andymai/gridfinity-layout-tool/issues/2839)) ([6aae33a](https://github.com/andymai/gridfinity-layout-tool/commit/6aae33a7026d6be08a2b78320eca37ae72bb35af))

## [4.302.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.301.0...gridfinity-layout-tool-v4.302.0) (2026-07-26)

### Features

- **bin-inspector:** localize catalog label suggestions to the user's language ([#2836](https://github.com/andymai/gridfinity-layout-tool/issues/2836)) ([ad78f1c](https://github.com/andymai/gridfinity-layout-tool/commit/ad78f1c9a855d77062bb3a9f8c27444f97cf3b09))

### Bug Fixes

- **build:** separate ML model weights from the app JS budget ([#2837](https://github.com/andymai/gridfinity-layout-tool/issues/2837)) ([d20518d](https://github.com/andymai/gridfinity-layout-tool/commit/d20518d5e89a1ee5001eb5f78795b198301406ee))

## [4.301.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.300.0...gridfinity-layout-tool-v4.301.0) (2026-07-26)

### Features

- **ci:** scheduled growth-gated retrain for the label-suggester model ([#2832](https://github.com/andymai/gridfinity-layout-tool/issues/2832)) ([7b2b644](https://github.com/andymai/gridfinity-layout-tool/commit/7b2b6440ebb863f2a6d5738caee195a2e720fdb8))

## [4.300.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.299.0...gridfinity-layout-tool-v4.300.0) (2026-07-25)

### Features

- **bin-inspector:** train and activate the label-suggester model ([#2830](https://github.com/andymai/gridfinity-layout-tool/issues/2830)) ([8c5fff0](https://github.com/andymai/gridfinity-layout-tool/commit/8c5fff0c634a554fcb7a67bb1e28a38bc6ddba7a))
- **bin-inspector:** trained popularity + co-occurrence prior for labels ([#2828](https://github.com/andymai/gridfinity-layout-tool/issues/2828)) ([4c05a18](https://github.com/andymai/gridfinity-layout-tool/commit/4c05a18582a9435073d6015edb90973854b5a7b9))

## [4.299.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.298.1...gridfinity-layout-tool-v4.299.0) (2026-07-25)

### Features

- **generation:** drainage and ventilation holes through the bin floor ([#2820](https://github.com/andymai/gridfinity-layout-tool/issues/2820)) ([d42f6b3](https://github.com/andymai/gridfinity-layout-tool/commit/d42f6b3fd9900dbdf5db6a2a7fb9c43d62e23f86))

## [4.298.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.298.0...gridfinity-layout-tool-v4.298.1) (2026-07-25)

### Bug Fixes

- **bin-inspector:** rank literal label matches above meaning-only ones ([#2825](https://github.com/andymai/gridfinity-layout-tool/issues/2825)) ([517c576](https://github.com/andymai/gridfinity-layout-tool/commit/517c57683bccc03d8f696c7ee09801907a9716b3))

## [4.298.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.297.0...gridfinity-layout-tool-v4.298.0) (2026-07-25)

### Features

- **bin-inspector:** concept + related-term semantic matching for labels ([#2823](https://github.com/andymai/gridfinity-layout-tool/issues/2823)) ([fcf55ed](https://github.com/andymai/gridfinity-layout-tool/commit/fcf55edcc6e148f901eedbf40ef7633817e21a3d))

## [4.297.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.296.0...gridfinity-layout-tool-v4.297.0) (2026-07-25)

### Features

- **bin-inspector:** smart on-device label autocomplete ([#2821](https://github.com/andymai/gridfinity-layout-tool/issues/2821)) ([60264c8](https://github.com/andymai/gridfinity-layout-tool/commit/60264c80bc1378b96f7ccfbfcddb91fe58b34104))

## [4.296.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.295.1...gridfinity-layout-tool-v4.296.0) (2026-07-25)

### Features

- **generation:** pattern removable divider pieces on slotted bins ([#2818](https://github.com/andymai/gridfinity-layout-tool/issues/2818)) ([186535b](https://github.com/andymai/gridfinity-layout-tool/commit/186535be4d8bce7e4102a0971938dfcc9d73f7ea))

## [4.295.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.295.0...gridfinity-layout-tool-v4.295.1) (2026-07-25)

### Bug Fixes

- **analytics:** suppress Firefox-for-iOS **firefox** error noise ([#2812](https://github.com/andymai/gridfinity-layout-tool/issues/2812)) ([f07eb91](https://github.com/andymai/gridfinity-layout-tool/commit/f07eb91f4838e04f9acb39b7c647394838991b58))

## [4.295.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.294.0...gridfinity-layout-tool-v4.295.0) (2026-07-25)

### Features

- **generation:** carry the wall pattern through compartment dividers ([#2814](https://github.com/andymai/gridfinity-layout-tool/issues/2814)) ([b73d067](https://github.com/andymai/gridfinity-layout-tool/commit/b73d067f55b7381f30e39d927c202467ee69cabe))

## [4.294.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.293.5...gridfinity-layout-tool-v4.294.0) (2026-07-25)

### Features

- **generation:** size wall, lid and tab text to the glyph ink box ([#2810](https://github.com/andymai/gridfinity-layout-tool/issues/2810)) ([3968d0f](https://github.com/andymai/gridfinity-layout-tool/commit/3968d0f25d88c3abb5fec7fba8fc807f2cc251cf))

## [4.293.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.293.4...gridfinity-layout-tool-v4.293.5) (2026-07-25)

### Bug Fixes

- **inspector:** stop height hints stretching the clearance cell ([#2808](https://github.com/andymai/gridfinity-layout-tool/issues/2808)) ([9582e85](https://github.com/andymai/gridfinity-layout-tool/commit/9582e85416ee57e6af0470fd6747f25bab2da9fd))

## [4.293.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.293.3...gridfinity-layout-tool-v4.293.4) (2026-07-25)

### Bug Fixes

- **designer:** raise the plate icon width cap to 11.5mm ([#2806](https://github.com/andymai/gridfinity-layout-tool/issues/2806)) ([f7f0953](https://github.com/andymai/gridfinity-layout-tool/commit/f7f0953ce0cf169311d1ef06e4e8047896f7566a))

## [4.293.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.293.2...gridfinity-layout-tool-v4.293.3) (2026-07-24)

### Bug Fixes

- **designer:** size plate hardware icons to their own silhouette ([#2804](https://github.com/andymai/gridfinity-layout-tool/issues/2804)) ([ba32852](https://github.com/andymai/gridfinity-layout-tool/commit/ba328529e6e5d6798c6688deeade8977c31c7383))

## [4.293.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.293.1...gridfinity-layout-tool-v4.293.2) (2026-07-24)

### Bug Fixes

- **designer:** stop label plates lifting stacked bins and printing holes ([#2802](https://github.com/andymai/gridfinity-layout-tool/issues/2802)) ([6eca10e](https://github.com/andymai/gridfinity-layout-tool/commit/6eca10efbe16ae5540ed85480b31ed8f2fc96298))

## [4.293.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.293.0...gridfinity-layout-tool-v4.293.1) (2026-07-24)

### Bug Fixes

- **deps:** bump transitive tar to 7.5.21 for GHSA-r292-9mhp-454m ([#2800](https://github.com/andymai/gridfinity-layout-tool/issues/2800)) ([4abb1e0](https://github.com/andymai/gridfinity-layout-tool/commit/4abb1e01ce2cac5e57aaf15a86a8ae8a4fee0ffc))

## [4.293.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.292.0...gridfinity-layout-tool-v4.293.0) (2026-07-24)

### Features

- **export:** mobile continue-on-desktop handoff via account sync ([#2797](https://github.com/andymai/gridfinity-layout-tool/issues/2797)) ([848ba05](https://github.com/andymai/gridfinity-layout-tool/commit/848ba051c1af59c44f9831b8f6287c7b4a501607))

## [4.292.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.291.0...gridfinity-layout-tool-v4.292.0) (2026-07-24)

### Features

- **baseplate:** first-run orientation card and post-export planner bridge ([#2796](https://github.com/andymai/gridfinity-layout-tool/issues/2796)) ([ac79186](https://github.com/andymai/gridfinity-layout-tool/commit/ac79186e8cd610730d953eda7257fd76c6300fb4))

## [4.291.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.290.0...gridfinity-layout-tool-v4.291.0) (2026-07-24)

### Features

- **bin-designer:** first-run orientation card and post-export planner bridge ([#2794](https://github.com/andymai/gridfinity-layout-tool/issues/2794)) ([12439a8](https://github.com/andymai/gridfinity-layout-tool/commit/12439a854ccc2000b6db8479a1eb991aba0097ba))

## [4.290.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.289.0...gridfinity-layout-tool-v4.290.0) (2026-07-24)

### Features

- **analytics:** per-surface conversion funnel events, remove dead welcome modal ([#2792](https://github.com/andymai/gridfinity-layout-tool/issues/2792)) ([53486c9](https://github.com/andymai/gridfinity-layout-tool/commit/53486c90786e0038020236929768d243ec1046f6))

## [4.289.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.288.4...gridfinity-layout-tool-v4.289.0) (2026-07-24)

### Features

- **baseplate:** add labeled assembly-map PNG to split export ZIPs ([#2788](https://github.com/andymai/gridfinity-layout-tool/issues/2788)) ([d164c75](https://github.com/andymai/gridfinity-layout-tool/commit/d164c75d373d04dc136cb6decb6aa92faba14d2d))

## [4.288.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.288.3...gridfinity-layout-tool-v4.288.4) (2026-07-24)

### Bug Fixes

- **generation:** pack diamond wall pattern as a tight staggered lattice ([#2789](https://github.com/andymai/gridfinity-layout-tool/issues/2789)) ([d8eb8e5](https://github.com/andymai/gridfinity-layout-tool/commit/d8eb8e5a39c67afe4a06484cbcc806d96a37f0f1))

## [4.288.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.288.2...gridfinity-layout-tool-v4.288.3) (2026-07-24)

### Bug Fixes

- **generation:** restore falling kumiko diagonals at bin corners ([#2785](https://github.com/andymai/gridfinity-layout-tool/issues/2785)) ([14ba236](https://github.com/andymai/gridfinity-layout-tool/commit/14ba236aa49684cd1b85a43e5b4a8575a5e667aa))

## [4.288.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.288.1...gridfinity-layout-tool-v4.288.2) (2026-07-23)

### Bug Fixes

- **bin-designer:** align lid enable toggle with other feature toggles ([#2781](https://github.com/andymai/gridfinity-layout-tool/issues/2781)) ([7daf80d](https://github.com/andymai/gridfinity-layout-tool/commit/7daf80d935180d94a32a719ca3000a15ceb5c1db))

## [4.288.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.288.0...gridfinity-layout-tool-v4.288.1) (2026-07-23)

### Bug Fixes

- **generation:** carry per-segment widths through every clip path, retune sakura ([#2780](https://github.com/andymai/gridfinity-layout-tool/issues/2780)) ([9954b82](https://github.com/andymai/gridfinity-layout-tool/commit/9954b826398ef06fbc0fd740eaab947dfbcc97f8))

## [4.288.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.287.2...gridfinity-layout-tool-v4.288.0) (2026-07-23)

### Features

- **bin-designer:** complete the kumiko pattern set — six new wall patterns ([#2777](https://github.com/andymai/gridfinity-layout-tool/issues/2777)) ([027630d](https://github.com/andymai/gridfinity-layout-tool/commit/027630d84b4275bbbe53c59d4fe6e7b08042d1bb))

## [4.287.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.287.1...gridfinity-layout-tool-v4.287.2) (2026-07-23)

### Bug Fixes

- **generation:** stop stale-bundle WASM 404s spawning a new issue per deploy ([#2776](https://github.com/andymai/gridfinity-layout-tool/issues/2776)) ([b791704](https://github.com/andymai/gridfinity-layout-tool/commit/b791704ef119e2e84e758156a9eeadcb1553e504))

## [4.287.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.287.0...gridfinity-layout-tool-v4.287.1) (2026-07-23)

### Bug Fixes

- **bin-designer:** sink click-in label sockets below the stacking plane ([#2774](https://github.com/andymai/gridfinity-layout-tool/issues/2774)) ([9ee8c85](https://github.com/andymai/gridfinity-layout-tool/commit/9ee8c85f638b76b2b668e4eb99a33682ea5a46ed))

## [4.287.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.286.1...gridfinity-layout-tool-v4.287.0) (2026-07-23)

### Features

- **bin-designer:** add kumiko wrapped-lattice wall patterns with mitsukude ([#2772](https://github.com/andymai/gridfinity-layout-tool/issues/2772)) ([193f6bf](https://github.com/andymai/gridfinity-layout-tool/commit/193f6bff4cdfdb634f6eddb8d63f19003f95753c))

## [4.286.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.286.0...gridfinity-layout-tool-v4.286.1) (2026-07-23)

### Bug Fixes

- **generation:** anchor lid retention magnets to the cavity bottom ([#2770](https://github.com/andymai/gridfinity-layout-tool/issues/2770)) ([47e0a1a](https://github.com/andymai/gridfinity-layout-tool/commit/47e0a1a5de5a1d6f44afd7a61fa7d2babd338354))

## [4.286.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.285.2...gridfinity-layout-tool-v4.286.0) (2026-07-23)

### Features

- **bin-designer:** adjustable lid thickness and magnetic fit relief ([#2768](https://github.com/andymai/gridfinity-layout-tool/issues/2768)) ([5376863](https://github.com/andymai/gridfinity-layout-tool/commit/53768634207e2abbc86fbc655cc329b0e13734db))

## [4.285.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.285.1...gridfinity-layout-tool-v4.285.2) (2026-07-23)

### Bug Fixes

- **lint:** re-arm eslint-plugin-boundaries after silent v7 breakage ([#2750](https://github.com/andymai/gridfinity-layout-tool/issues/2750)) ([353331f](https://github.com/andymai/gridfinity-layout-tool/commit/353331f679df490f9871b6627da5e4b2b6fc3d7d))

## [4.285.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.285.0...gridfinity-layout-tool-v4.285.1) (2026-07-23)

### Bug Fixes

- **design-system:** center Input left icon vertically ([#2746](https://github.com/andymai/gridfinity-layout-tool/issues/2746)) ([2a3ffd2](https://github.com/andymai/gridfinity-layout-tool/commit/2a3ffd24b321313123f5aede56c35f3c8ec7715f))

## [4.285.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.284.0...gridfinity-layout-tool-v4.285.0) (2026-07-23)

### Features

- **labs:** graduate collab, STL import, and bin size suggestions ([#2742](https://github.com/andymai/gridfinity-layout-tool/issues/2742)) ([ad99bf6](https://github.com/andymai/gridfinity-layout-tool/commit/ad99bf61bc2fc169416dcf2742181de477436c7a))

## [4.284.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.283.0...gridfinity-layout-tool-v4.284.0) (2026-07-23)

### Features

- **designer:** gate wall and lid text behind toggles ([#2737](https://github.com/andymai/gridfinity-layout-tool/issues/2737)) ([6cd0b95](https://github.com/andymai/gridfinity-layout-tool/commit/6cd0b95ff2a32f889f62c7d5360f5e79f4cceef0))

## [4.283.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.282.3...gridfinity-layout-tool-v4.283.0) (2026-07-23)

### Features

- **settings:** replace the non-square grid switch with a linked X/Y control ([#2736](https://github.com/andymai/gridfinity-layout-tool/issues/2736)) ([f34058f](https://github.com/andymai/gridfinity-layout-tool/commit/f34058f1a5f5cb8c3c2da72db83245f4c00f3053))

## [4.282.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.282.2...gridfinity-layout-tool-v4.282.3) (2026-07-23)

### Bug Fixes

- **layout:** scale custom drawer shapes by the Y grid pitch on non-square grids ([#2734](https://github.com/andymai/gridfinity-layout-tool/issues/2734)) ([fd453cb](https://github.com/andymai/gridfinity-layout-tool/commit/fd453cb9982d455cd511f4ade8d85415855a23cc))

## [4.282.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.282.1...gridfinity-layout-tool-v4.282.2) (2026-07-22)

### Bug Fixes

- **deps:** patch fast-uri and sharp security advisories ([#2731](https://github.com/andymai/gridfinity-layout-tool/issues/2731)) ([fca2878](https://github.com/andymai/gridfinity-layout-tool/commit/fca287859ec3f1e3e9a0ac8c5eccb593958f3256))

## [4.282.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.282.0...gridfinity-layout-tool-v4.282.1) (2026-07-22)

### Bug Fixes

- **designer:** engrave cutout labels on the recess floor ([#2726](https://github.com/andymai/gridfinity-layout-tool/issues/2726)) ([#2729](https://github.com/andymai/gridfinity-layout-tool/issues/2729)) ([8ad0119](https://github.com/andymai/gridfinity-layout-tool/commit/8ad0119ee690c3e36fadac1ba8432a0d9a95388a))

## [4.282.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.281.0...gridfinity-layout-tool-v4.282.0) (2026-07-22)

### Features

- **labels:** scale label sockets to the print nozzle ([#2690](https://github.com/andymai/gridfinity-layout-tool/issues/2690)) ([#2727](https://github.com/andymai/gridfinity-layout-tool/issues/2727)) ([01b5694](https://github.com/andymai/gridfinity-layout-tool/commit/01b56940ef778e68ffc90ad4274c576e0da56e8d))

## [4.281.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.280.0...gridfinity-layout-tool-v4.281.0) (2026-07-22)

### Features

- **designer:** auto-fit surface text on the bin's outer walls ([#2695](https://github.com/andymai/gridfinity-layout-tool/issues/2695)) ([#2723](https://github.com/andymai/gridfinity-layout-tool/issues/2723)) ([1c44640](https://github.com/andymai/gridfinity-layout-tool/commit/1c446408f2359864962295cc04e95302356ea3c2))

## [4.280.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.279.1...gridfinity-layout-tool-v4.280.0) (2026-07-22)

### Features

- **designer:** engraved, embossed & through-cut text on the lid top ([#2695](https://github.com/andymai/gridfinity-layout-tool/issues/2695)) ([#2720](https://github.com/andymai/gridfinity-layout-tool/issues/2720)) ([56f45df](https://github.com/andymai/gridfinity-layout-tool/commit/56f45dfbaeba3d255e9f0d122e9914e48b5c3f6b))

## [4.279.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.279.0...gridfinity-layout-tool-v4.279.1) (2026-07-22)

### Bug Fixes

- **baseplate:** stop navigation from dropping an unsaved layout's padding ([#2721](https://github.com/andymai/gridfinity-layout-tool/issues/2721)) ([f7b1277](https://github.com/andymai/gridfinity-layout-tool/commit/f7b12777db54b57582f0a52b4d4c60b74d026b39))

## [4.279.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.278.1...gridfinity-layout-tool-v4.279.0) (2026-07-22)

### Features

- **baseplate:** compose padding into every custom shape + show its rim in the layout ([#2705](https://github.com/andymai/gridfinity-layout-tool/issues/2705)) ([#2718](https://github.com/andymai/gridfinity-layout-tool/issues/2718)) ([edebde2](https://github.com/andymai/gridfinity-layout-tool/commit/edebde249483f7a4df4a502381443c88952a0f8a))

## [4.278.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.278.0...gridfinity-layout-tool-v4.278.1) (2026-07-22)

### Bug Fixes

- **drawer:** stop measured size from silently resizing the grid ([#2705](https://github.com/andymai/gridfinity-layout-tool/issues/2705)) ([#2715](https://github.com/andymai/gridfinity-layout-tool/issues/2715)) ([725eb7e](https://github.com/andymai/gridfinity-layout-tool/commit/725eb7e48d0a181a784e1c58d2c30b575bdf1352))

## [4.278.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.277.0...gridfinity-layout-tool-v4.278.0) (2026-07-22)

### Features

- **designer:** support-free tapered magnet pads with rounded corners ([#2714](https://github.com/andymai/gridfinity-layout-tool/issues/2714)) ([bc1f6db](https://github.com/andymai/gridfinity-layout-tool/commit/bc1f6db45c64bb03c7583cc415d836f55616d11c))

## [4.277.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.276.0...gridfinity-layout-tool-v4.277.0) (2026-07-22)

### Features

- **designer:** non-square grid polish — baseplate echo + outline overlay ([#2704](https://github.com/andymai/gridfinity-layout-tool/issues/2704)) ([5d80881](https://github.com/andymai/gridfinity-layout-tool/commit/5d80881fb9c36bdd5a6357d43b1975f94f4c0a1c))

## [4.276.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.275.0...gridfinity-layout-tool-v4.276.0) (2026-07-22)

### Features

- **designer:** non-square depth axis in the 3D layout preview ([#2704](https://github.com/andymai/gridfinity-layout-tool/issues/2704)) ([7f47d12](https://github.com/andymai/gridfinity-layout-tool/commit/7f47d12644aca146d212f94f7913958ec3d2dab7))

## [4.275.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.274.0...gridfinity-layout-tool-v4.275.0) (2026-07-22)

### Features

- non-square grid for the layout and baseplates ([#2704](https://github.com/andymai/gridfinity-layout-tool/issues/2704)) ([4f60f1f](https://github.com/andymai/gridfinity-layout-tool/commit/4f60f1f79855f035ad4334eafe1304fd8c378f50))

## [4.274.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.273.2...gridfinity-layout-tool-v4.274.0) (2026-07-21)

### Features

- **designer:** rearchitect lid customization into its own group ([#2702](https://github.com/andymai/gridfinity-layout-tool/issues/2702)) ([e6a475e](https://github.com/andymai/gridfinity-layout-tool/commit/e6a475e7a176c96cfe2e028dcd53bd1ab842dee9))

## [4.273.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.273.1...gridfinity-layout-tool-v4.273.2) (2026-07-21)

### Bug Fixes

- **designer:** reject bins where magnet corner pads would merge ([#2698](https://github.com/andymai/gridfinity-layout-tool/issues/2698)) ([#2700](https://github.com/andymai/gridfinity-layout-tool/issues/2700)) ([a0ae551](https://github.com/andymai/gridfinity-layout-tool/commit/a0ae5519995bd0bc9c748f00f40bb702baab4bb0))

## [4.273.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.273.0...gridfinity-layout-tool-v4.273.1) (2026-07-21)

### Bug Fixes

- **designer:** correct magnetic lid geometry and panel layout ([#2694](https://github.com/andymai/gridfinity-layout-tool/issues/2694)) ([#2698](https://github.com/andymai/gridfinity-layout-tool/issues/2698)) ([a3d134b](https://github.com/andymai/gridfinity-layout-tool/commit/a3d134b3d005ad20c9c86cbda78c9ec6e704e77b))

## [4.273.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.272.0...gridfinity-layout-tool-v4.273.0) (2026-07-21)

### Features

- **designer:** magnetic-retention lids and tray tops ([#2694](https://github.com/andymai/gridfinity-layout-tool/issues/2694)) ([#2696](https://github.com/andymai/gridfinity-layout-tool/issues/2696)) ([6049597](https://github.com/andymai/gridfinity-layout-tool/commit/60495976067fe3aa720248078e24ce18d1bc017c))

## [4.272.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.271.0...gridfinity-layout-tool-v4.272.0) (2026-07-21)

### Features

- **designer:** add round, diamond, triangle, and slot wall patterns with scale control ([#2692](https://github.com/andymai/gridfinity-layout-tool/issues/2692)) ([773286d](https://github.com/andymai/gridfinity-layout-tool/commit/773286d6bdc89e60c6431f0993e2107d79319d3c))

## [4.271.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.270.0...gridfinity-layout-tool-v4.271.0) (2026-07-21)

### Features

- **designer:** slide-channel socket style for label tabs ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2689](https://github.com/andymai/gridfinity-layout-tool/issues/2689)) ([d635b23](https://github.com/andymai/gridfinity-layout-tool/commit/d635b23d17040589e2b79f8a0e322331fa98da96))

## [4.270.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.269.0...gridfinity-layout-tool-v4.270.0) (2026-07-21)

### Features

- **designer:** hardware icons on swappable label plates ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2687](https://github.com/andymai/gridfinity-layout-tool/issues/2687)) ([e744326](https://github.com/andymai/gridfinity-layout-tool/commit/e7443262fadecd48f6227b2c6b1c683e7c28ff07))

## [4.269.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.268.1...gridfinity-layout-tool-v4.269.0) (2026-07-21)

### Features

- **designer:** paint_color face zones for label plates ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2685](https://github.com/andymai/gridfinity-layout-tool/issues/2685)) ([8759ef9](https://github.com/andymai/gridfinity-layout-tool/commit/8759ef960930b13cbc040c84a0e2b14f8a481db0))

## [4.268.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.268.0...gridfinity-layout-tool-v4.268.1) (2026-07-21)

### Bug Fixes

- **designer:** flare v1-compat channel ends on 1U label plates ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2683](https://github.com/andymai/gridfinity-layout-tool/issues/2683)) ([0965a89](https://github.com/andymai/gridfinity-layout-tool/commit/0965a8989f231267b797bb425b672725c3d160c3))

## [4.268.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.267.0...gridfinity-layout-tool-v4.268.0) (2026-07-21)

### Features

- **designer:** label socket fit-calibration coupon ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2681](https://github.com/andymai/gridfinity-layout-tool/issues/2681)) ([53e142b](https://github.com/andymai/gridfinity-layout-tool/commit/53e142b438d75d0bf3eaecb9431f4231b2aca283))

## [4.267.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.266.1...gridfinity-layout-tool-v4.267.0) (2026-07-21)

### Features

- **print-export:** label plate counts in the print list ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2677](https://github.com/andymai/gridfinity-layout-tool/issues/2677)) ([2b1bc35](https://github.com/andymai/gridfinity-layout-tool/commit/2b1bc352394d7f15930b2e5487dc35a7f328fdad))

## [4.266.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.266.0...gridfinity-layout-tool-v4.266.1) (2026-07-21)

### Bug Fixes

- **deps:** patch brace-expansion and protobufjs DoS advisories ([#2678](https://github.com/andymai/gridfinity-layout-tool/issues/2678)) ([7409d20](https://github.com/andymai/gridfinity-layout-tool/commit/7409d2083ed779e6067855d585513d4efd06e377))

## [4.266.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.265.0...gridfinity-layout-tool-v4.266.0) (2026-07-20)

### Features

- **designer:** batch label plate export in the layout ZIP ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2675](https://github.com/andymai/gridfinity-layout-tool/issues/2675)) ([f5f2c50](https://github.com/andymai/gridfinity-layout-tool/commit/f5f2c50095428d6792679f92c527a13da5631855))

## [4.265.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.264.0...gridfinity-layout-tool-v4.265.0) (2026-07-20)

### Features

- **designer:** printable label plates for socket-mode tabs ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2673](https://github.com/andymai/gridfinity-layout-tool/issues/2673)) ([c9e7a59](https://github.com/andymai/gridfinity-layout-tool/commit/c9e7a59e27313b58227f843a80cb83aae7981116))

## [4.264.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.263.0...gridfinity-layout-tool-v4.264.0) (2026-07-20)

### Features

- **designer:** swappable-label socket mode for label tabs ([#2666](https://github.com/andymai/gridfinity-layout-tool/issues/2666)) ([#2669](https://github.com/andymai/gridfinity-layout-tool/issues/2669)) ([e1a2d29](https://github.com/andymai/gridfinity-layout-tool/commit/e1a2d29258beb02d53d9aed67aed88c5215fff80))

## [4.263.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.262.0...gridfinity-layout-tool-v4.263.0) (2026-07-20)

### Features

- **baseplate:** capture preview thumbnails for the library manager ([#2670](https://github.com/andymai/gridfinity-layout-tool/issues/2670)) ([ae455b0](https://github.com/andymai/gridfinity-layout-tool/commit/ae455b0b2c8b306238debb3505c41e43037ad9f3))

## [4.262.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.261.0...gridfinity-layout-tool-v4.262.0) (2026-07-20)

### Features

- **designer:** tag appearance customization (icons & colors) ([#2652](https://github.com/andymai/gridfinity-layout-tool/issues/2652)) ([c661bcb](https://github.com/andymai/gridfinity-layout-tool/commit/c661bcbdec53f2315f292af112c3e74014fd7e0f))

## [4.261.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.260.3...gridfinity-layout-tool-v4.261.0) (2026-07-20)

### Features

- **preview:** render real design geometry for linked bins in 3D preview ([#2654](https://github.com/andymai/gridfinity-layout-tool/issues/2654)) ([7744398](https://github.com/andymai/gridfinity-layout-tool/commit/774439859c88f29133e0ce7a8afa54140cf234ea))

## [4.260.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.260.2...gridfinity-layout-tool-v4.260.3) (2026-07-20)

### Bug Fixes

- **shell:** bin list table edge-to-edge and sidebar group cleanup ([#2663](https://github.com/andymai/gridfinity-layout-tool/issues/2663)) ([10cae9a](https://github.com/andymai/gridfinity-layout-tool/commit/10cae9a4061c4c862451b251ee89d4642c9006f4))

## [4.260.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.260.1...gridfinity-layout-tool-v4.260.2) (2026-07-20)

### Bug Fixes

- **baseplate:** replace flat connector key with locking puzzle-lobe dogbone ([#2642](https://github.com/andymai/gridfinity-layout-tool/issues/2642)) ([921f102](https://github.com/andymai/gridfinity-layout-tool/commit/921f102b0a9c10450ca0ef922a6c9551a74ad505)), closes [#2637](https://github.com/andymai/gridfinity-layout-tool/issues/2637)

## [4.260.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.260.0...gridfinity-layout-tool-v4.260.1) (2026-07-20)

### Bug Fixes

- **baseplate:** snap clip can actually be inserted — thin the retaining wall, trim the barb ([#2643](https://github.com/andymai/gridfinity-layout-tool/issues/2643)) ([5456f0d](https://github.com/andymai/gridfinity-layout-tool/commit/5456f0d4a3087178257c88fbb088a85693f0a7aa)), closes [#2638](https://github.com/andymai/gridfinity-layout-tool/issues/2638)

## [4.260.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.259.0...gridfinity-layout-tool-v4.260.0) (2026-07-20)

### Features

- **designer:** partial-length and custom removable dividers ([#2651](https://github.com/andymai/gridfinity-layout-tool/issues/2651)) ([3ecf54c](https://github.com/andymai/gridfinity-layout-tool/commit/3ecf54ccf98a3c858310d0aa6dee682b0f82e857))

## [4.259.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.258.0...gridfinity-layout-tool-v4.259.0) (2026-07-20)

### Features

- **supporters:** recency signals, supporter messages, and find-your-bin ([#2648](https://github.com/andymai/gridfinity-layout-tool/issues/2648)) ([6508777](https://github.com/andymai/gridfinity-layout-tool/commit/6508777503a8ddfe48568963f1cec6fdaf2257ee))

## [4.258.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.257.0...gridfinity-layout-tool-v4.258.0) (2026-07-20)

### Features

- **shell:** regroup sidebar into labeled clusters with progressive disclosure ([#2644](https://github.com/andymai/gridfinity-layout-tool/issues/2644)) ([ce08225](https://github.com/andymai/gridfinity-layout-tool/commit/ce0822588f362fee7088f4fe0998b3d222d4f1b8))

## [4.257.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.256.0...gridfinity-layout-tool-v4.257.0) (2026-07-20)

### Features

- **baseplate:** compose stack printing with detached margins ([#2641](https://github.com/andymai/gridfinity-layout-tool/issues/2641)) ([#2645](https://github.com/andymai/gridfinity-layout-tool/issues/2645)) ([2b97376](https://github.com/andymai/gridfinity-layout-tool/commit/2b97376550900323b84d87c8b24c07dba01d6e30))

## [4.256.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.255.0...gridfinity-layout-tool-v4.256.0) (2026-07-19)

### Features

- **designer:** preserve tool relief in STL imprint pockets ([#2639](https://github.com/andymai/gridfinity-layout-tool/issues/2639)) ([a5eb89c](https://github.com/andymai/gridfinity-layout-tool/commit/a5eb89c387cb9ce7f44537bba3a38ee63a619c4c))

## [4.255.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.254.0...gridfinity-layout-tool-v4.255.0) (2026-07-19)

### Features

- **designer:** per-compartment cross dividers with face receptacles ([#2635](https://github.com/andymai/gridfinity-layout-tool/issues/2635)) ([eddb8a6](https://github.com/andymai/gridfinity-layout-tool/commit/eddb8a6ff675be3999c99be44597f5fdd4e1db67))

## [4.254.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.253.0...gridfinity-layout-tool-v4.254.0) (2026-07-19)

### Features

- **designer:** interlocking dividers for both directions at once ([#2632](https://github.com/andymai/gridfinity-layout-tool/issues/2632)) ([aeb7be5](https://github.com/andymai/gridfinity-layout-tool/commit/aeb7be53fad1e402a38da0e2c7479670b3126d53))

## [4.253.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.252.2...gridfinity-layout-tool-v4.253.0) (2026-07-18)

### Features

- **designer:** precise scanned-STL outlines, 5mm clearance cap, free import rotation ([#2628](https://github.com/andymai/gridfinity-layout-tool/issues/2628)) ([9651642](https://github.com/andymai/gridfinity-layout-tool/commit/9651642bf9dbb1b89c3deec1045d5a027b1e8879))

## [4.252.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.252.1...gridfinity-layout-tool-v4.252.2) (2026-07-18)

### Bug Fixes

- **worker:** recover the brepkit kernel after a borrow-flag poison ([#2626](https://github.com/andymai/gridfinity-layout-tool/issues/2626)) ([49767d0](https://github.com/andymai/gridfinity-layout-tool/commit/49767d08e7d0463f18a89d0042150f461a3fe1bc))

## [4.252.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.252.0...gridfinity-layout-tool-v4.252.1) (2026-07-17)

### Bug Fixes

- **print-export:** stop zeroing acceleration in multi-color 3MF exports ([#2623](https://github.com/andymai/gridfinity-layout-tool/issues/2623)) ([d49503d](https://github.com/andymai/gridfinity-layout-tool/commit/d49503dc62dec3a3c9f4fe954ebcd8bd0c523f73))

## [4.252.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.251.0...gridfinity-layout-tool-v4.252.0) (2026-07-17)

### Features

- **designer:** import STL files as 3D imprint cutouts ([#2618](https://github.com/andymai/gridfinity-layout-tool/issues/2618)) ([54356f7](https://github.com/andymai/gridfinity-layout-tool/commit/54356f73b8b10aba1cedeeab692a8ff036c51ba2))

## [4.251.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.250.0...gridfinity-layout-tool-v4.251.0) (2026-07-17)

### Features

- **baseplate:** compose padding with corner-cut shapes, lift corner radius cap ([#2619](https://github.com/andymai/gridfinity-layout-tool/issues/2619)) ([35c7519](https://github.com/andymai/gridfinity-layout-tool/commit/35c7519ea6c8b538f14902d83481b35d669ae650))

## [4.250.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.249.0...gridfinity-layout-tool-v4.250.0) (2026-07-16)

### Features

- **seo:** answer-first lead paragraphs on sizes and what-is pages ([#2609](https://github.com/andymai/gridfinity-layout-tool/issues/2609)) ([c42da04](https://github.com/andymai/gridfinity-layout-tool/commit/c42da049d3c641f69e59cc99e60f89cec90df37d))
- **seo:** make homepage content visible to search crawlers ([#2610](https://github.com/andymai/gridfinity-layout-tool/issues/2610)) ([df3a82c](https://github.com/andymai/gridfinity-layout-tool/commit/df3a82cff6a70b19579bac8a057497645083b4cf))
- **seo:** position generator page against other online generators ([#2608](https://github.com/andymai/gridfinity-layout-tool/issues/2608)) ([43b1488](https://github.com/andymai/gridfinity-layout-tool/commit/43b14887cbe78f1fd13e21d776eaa6d7e653bff7))

## [4.249.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.248.4...gridfinity-layout-tool-v4.249.0) (2026-07-16)

### Features

- **drawer:** enter measured drawer size in mm with fit and slack feedback ([#2606](https://github.com/andymai/gridfinity-layout-tool/issues/2606)) ([84a1a11](https://github.com/andymai/gridfinity-layout-tool/commit/84a1a11820dc283726e2f495d49ff261c35fd08b))

## [4.248.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.248.3...gridfinity-layout-tool-v4.248.4) (2026-07-16)

### Bug Fixes

- **shell:** polish sidebars and top bar across desktop, tablet, and mobile ([#2603](https://github.com/andymai/gridfinity-layout-tool/issues/2603)) ([46d2d27](https://github.com/andymai/gridfinity-layout-tool/commit/46d2d27a4b31c52aeb46aa18954fd96f1d53ee6c))

## [4.248.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.248.2...gridfinity-layout-tool-v4.248.3) (2026-07-15)

### Bug Fixes

- **baseplate:** stop discarding a saved baseplate name silently ([#2599](https://github.com/andymai/gridfinity-layout-tool/issues/2599)) ([9ba3670](https://github.com/andymai/gridfinity-layout-tool/commit/9ba3670244f66f8c2d05bfb26da08afbafa07b00))

## [4.248.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.248.1...gridfinity-layout-tool-v4.248.2) (2026-07-15)

### Bug Fixes

- **baseplate:** flatten the generator header to match the designer ([#2590](https://github.com/andymai/gridfinity-layout-tool/issues/2590)) ([f4313c3](https://github.com/andymai/gridfinity-layout-tool/commit/f4313c3b4e77b665b1cd0b3c5f5fe188a5dbb55b))

## [4.248.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.248.0...gridfinity-layout-tool-v4.248.1) (2026-07-15)

### Bug Fixes

- serve /supporters instead of 404ing it ([#2596](https://github.com/andymai/gridfinity-layout-tool/issues/2596)) ([3791406](https://github.com/andymai/gridfinity-layout-tool/commit/3791406bb630673cb7c3580cc7d77520445d3a48))

## [4.248.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.247.1...gridfinity-layout-tool-v4.248.0) (2026-07-15)

### Features

- **supporters:** keep the supporters page up to date automatically ([#2593](https://github.com/andymai/gridfinity-layout-tool/issues/2593)) ([1ec7747](https://github.com/andymai/gridfinity-layout-tool/commit/1ec7747435ba0c6fed1035f70c17649515ee2e48))

## [4.247.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.247.0...gridfinity-layout-tool-v4.247.1) (2026-07-15)

### Bug Fixes

- **sidebar:** make baseplate, drawer shape, and stack solver match the sidebar ([#2589](https://github.com/andymai/gridfinity-layout-tool/issues/2589)) ([f5cbd59](https://github.com/andymai/gridfinity-layout-tool/commit/f5cbd59b42ccf63cbcec439a0ae5b5b76faac659))

## [4.247.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.246.1...gridfinity-layout-tool-v4.247.0) (2026-07-15)

### Features

- **bin-designer:** add per-label size control ([#2586](https://github.com/andymai/gridfinity-layout-tool/issues/2586)) ([#2587](https://github.com/andymai/gridfinity-layout-tool/issues/2587)) ([a991d7c](https://github.com/andymai/gridfinity-layout-tool/commit/a991d7cc30e10e20bf066e7bbd03cdba4f7cb4ae))

## [4.246.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.246.0...gridfinity-layout-tool-v4.246.1) (2026-07-14)

### Bug Fixes

- **bin-designer:** keep cutout labels visible on narrow cutouts ([#2584](https://github.com/andymai/gridfinity-layout-tool/issues/2584)) ([843a884](https://github.com/andymai/gridfinity-layout-tool/commit/843a8841c3f1ecf3ac78166d717042fac430e1f0))

## [4.246.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.245.3...gridfinity-layout-tool-v4.246.0) (2026-07-13)

### Features

- **i18n:** add Italian localization ([#2566](https://github.com/andymai/gridfinity-layout-tool/issues/2566)) ([c7c01b2](https://github.com/andymai/gridfinity-layout-tool/commit/c7c01b2f2173d6c434f0d5ee9d25b6d56850e706))

## [4.245.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.245.2...gridfinity-layout-tool-v4.245.3) (2026-07-13)

### Bug Fixes

- **baseplate:** thicken magnet pad walls ([#2560](https://github.com/andymai/gridfinity-layout-tool/issues/2560)) ([f08fe9b](https://github.com/andymai/gridfinity-layout-tool/commit/f08fe9baef73111e662911329af09752154fbb4e))

## [4.245.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.245.1...gridfinity-layout-tool-v4.245.2) (2026-07-13)

### Bug Fixes

- **baseplate:** widen 0.6mm magnet pad margin to a full 3 perimeters ([#2563](https://github.com/andymai/gridfinity-layout-tool/issues/2563)) ([26ac0c5](https://github.com/andymai/gridfinity-layout-tool/commit/26ac0c534774b545e5bf0aa33dd80c69ff7ccb7d))

## [4.245.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.245.0...gridfinity-layout-tool-v4.245.1) (2026-07-13)

### Bug Fixes

- **baseplate:** key mesh cache on nozzle for lightweight magnet pads ([#2561](https://github.com/andymai/gridfinity-layout-tool/issues/2561)) ([706ef03](https://github.com/andymai/gridfinity-layout-tool/commit/706ef0358319a799c33c62819e2cd6399d25304f))

## [4.245.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.244.2...gridfinity-layout-tool-v4.245.0) (2026-07-12)

### Features

- **labs:** graduate custom drawer shapes out of labs ([#2557](https://github.com/andymai/gridfinity-layout-tool/issues/2557)) ([03b7963](https://github.com/andymai/gridfinity-layout-tool/commit/03b79633b18c3eaaed3d967a162477447081add9))

## [4.244.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.244.1...gridfinity-layout-tool-v4.244.2) (2026-07-12)

### Bug Fixes

- **baseplate:** apply connector fit offset to split-piece geometry ([#2555](https://github.com/andymai/gridfinity-layout-tool/issues/2555)) ([5b79efd](https://github.com/andymai/gridfinity-layout-tool/commit/5b79efd9d6aae36f7714e80a1975a0a5eef87a51)), closes [#2554](https://github.com/andymai/gridfinity-layout-tool/issues/2554)

## [4.244.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.244.0...gridfinity-layout-tool-v4.244.1) (2026-07-12)

### Bug Fixes

- **grid-editor:** keep axis labels clear of the overhang margin band ([#2549](https://github.com/andymai/gridfinity-layout-tool/issues/2549)) ([#2552](https://github.com/andymai/gridfinity-layout-tool/issues/2552)) ([a217b7c](https://github.com/andymai/gridfinity-layout-tool/commit/a217b7c7ee3bbe119316a84abbab09cd222ae4e1))

## [4.244.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.243.0...gridfinity-layout-tool-v4.244.0) (2026-07-12)

### Features

- **baseplate:** configurable magnet anchor for grids larger than 42mm ([#2550](https://github.com/andymai/gridfinity-layout-tool/issues/2550)) ([cdcb338](https://github.com/andymai/gridfinity-layout-tool/commit/cdcb3384de19a56e7913901a87c86591e5af0158))

## [4.243.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.242.1...gridfinity-layout-tool-v4.243.0) (2026-07-12)

### Features

- **drawer-shape:** per-corner cuts editor with chamfer, radius, and notch ([#2546](https://github.com/andymai/gridfinity-layout-tool/issues/2546)) ([31e762f](https://github.com/andymai/gridfinity-layout-tool/commit/31e762f83858a1fe535436461eddfe4ece019152))

## [4.242.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.242.0...gridfinity-layout-tool-v4.242.1) (2026-07-12)

### Bug Fixes

- strengthen magnet hole pads for wide nozzles ([#2544](https://github.com/andymai/gridfinity-layout-tool/issues/2544)) ([dd720ca](https://github.com/andymai/gridfinity-layout-tool/commit/dd720ca93bf903b3dda7561e38f704f35cc0f9de))

## [4.242.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.241.0...gridfinity-layout-tool-v4.242.0) (2026-07-12)

### Features

- **drawer-shape:** cell-paint shape editor and bin-layout tracing behind labs flag ([#2542](https://github.com/andymai/gridfinity-layout-tool/issues/2542)) ([74bee99](https://github.com/andymai/gridfinity-layout-tool/commit/74bee99defce056aa4dc68b9596552305ad7853f))

## [4.241.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.240.0...gridfinity-layout-tool-v4.241.0) (2026-07-12)

### Features

- **baseplate:** hide shape-subsumed controls and explain shaped drawers in the panel ([#2539](https://github.com/andymai/gridfinity-layout-tool/issues/2539)) ([68b1649](https://github.com/andymai/gridfinity-layout-tool/commit/68b1649b4c3112314b748adfb3c0bd70d9bb93ae))

## [4.240.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.239.0...gridfinity-layout-tool-v4.240.0) (2026-07-12)

### Features

- **grid:** gate bin placement and render the drawer outline in the layout tab ([#2537](https://github.com/andymai/gridfinity-layout-tool/issues/2537)) ([eadba86](https://github.com/andymai/gridfinity-layout-tool/commit/eadba86c5a408df954f78f6bbd2ba61475c36303))

## [4.239.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.238.0...gridfinity-layout-tool-v4.239.0) (2026-07-12)

### Features

- **drawer:** setOutline command, resize adaptation, and outline persistence guards ([#2535](https://github.com/andymai/gridfinity-layout-tool/issues/2535)) ([b0cb5d5](https://github.com/andymai/gridfinity-layout-tool/commit/b0cb5d58084c5092033b220065212e477ba1b21d))

## [4.238.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.237.0...gridfinity-layout-tool-v4.238.0) (2026-07-12)

### Features

- **baseplate:** split shaped plates with outline-aware pieces ([#2534](https://github.com/andymai/gridfinity-layout-tool/issues/2534)) ([7ec7e6f](https://github.com/andymai/gridfinity-layout-tool/commit/7ec7e6f87b003802e6ababfe654eb603322ee636))

## [4.237.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.236.0...gridfinity-layout-tool-v4.237.0) (2026-07-12)

### Features

- **baseplate:** generate non-rectangular baseplates from drawer outlines ([#2532](https://github.com/andymai/gridfinity-layout-tool/issues/2532)) ([02ad023](https://github.com/andymai/gridfinity-layout-tool/commit/02ad023df6ac65eb10e5a3acfbe8acbf64fab9bc))

## [4.236.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.235.1...gridfinity-layout-tool-v4.236.0) (2026-07-11)

### Features

- **drawer:** add drawer outline model for non-rectangular drawers ([#2530](https://github.com/andymai/gridfinity-layout-tool/issues/2530)) ([8cb37f9](https://github.com/andymai/gridfinity-layout-tool/commit/8cb37f9454cc1e9bbf579deea262d8e907ddacce))

## [4.235.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.235.0...gridfinity-layout-tool-v4.235.1) (2026-07-11)

### Bug Fixes

- **baseplate:** edge-anchor magnet holes on grid units larger than 42mm ([#2526](https://github.com/andymai/gridfinity-layout-tool/issues/2526)) ([11b6d5e](https://github.com/andymai/gridfinity-layout-tool/commit/11b6d5e8551aea599d565748166d587503bb62da))

## [4.235.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.234.1...gridfinity-layout-tool-v4.235.0) (2026-07-11)

### Features

- **baseplate:** multiple saved baseplate designs with per-layout active selection ([#2522](https://github.com/andymai/gridfinity-layout-tool/issues/2522)) ([9464ee7](https://github.com/andymai/gridfinity-layout-tool/commit/9464ee7c584938595d8a1f2ba1f6ddef440bbeb7))

## [4.234.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.234.0...gridfinity-layout-tool-v4.234.1) (2026-07-11)

### Bug Fixes

- **design-linking:** infer half-unit edge from drawer & warn on mismatch ([#2518](https://github.com/andymai/gridfinity-layout-tool/issues/2518)) ([#2520](https://github.com/andymai/gridfinity-layout-tool/issues/2520)) ([09bfa78](https://github.com/andymai/gridfinity-layout-tool/commit/09bfa7862a533f65abe9ba34f8b10843a54b4350))

## [4.234.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.233.0...gridfinity-layout-tool-v4.234.0) (2026-07-11)

### Features

- **bin-designer:** add top accent color band ([#2516](https://github.com/andymai/gridfinity-layout-tool/issues/2516)) ([a622c2b](https://github.com/andymai/gridfinity-layout-tool/commit/a622c2bb7306e08a6d07ad467c5283251f100065))

## [4.233.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.232.0...gridfinity-layout-tool-v4.233.0) (2026-07-09)

### Features

- **a11y:** support Windows High Contrast Mode (forced-colors) ([#2505](https://github.com/andymai/gridfinity-layout-tool/issues/2505)) ([6c9724f](https://github.com/andymai/gridfinity-layout-tool/commit/6c9724fd2012c95d7d9e5a8fd5a4978865235f5d))

## [4.232.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.231.0...gridfinity-layout-tool-v4.232.0) (2026-07-09)

### Features

- **a11y:** add Accessibility settings tab (high-contrast, category patterns) ([#2510](https://github.com/andymai/gridfinity-layout-tool/issues/2510)) ([6734dad](https://github.com/andymai/gridfinity-layout-tool/commit/6734dad6da4a149b249787c93eb84d67b043d7dd))

## [4.231.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.230.0...gridfinity-layout-tool-v4.231.0) (2026-07-09)

### Features

- **a11y:** add screen-reader text alternative for the 3D preview ([#2509](https://github.com/andymai/gridfinity-layout-tool/issues/2509)) ([882b75b](https://github.com/andymai/gridfinity-layout-tool/commit/882b75bbcf382fb1b6235371be0a211cb547bd33))

## [4.230.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.229.1...gridfinity-layout-tool-v4.230.0) (2026-07-09)

### Features

- **a11y:** localize grid screen-reader announcements and bin labels ([#2503](https://github.com/andymai/gridfinity-layout-tool/issues/2503)) ([d278f71](https://github.com/andymai/gridfinity-layout-tool/commit/d278f71b353ae758f02689aa41c01e7a320d1d2c))

## [4.229.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.229.0...gridfinity-layout-tool-v4.229.1) (2026-07-09)

### Bug Fixes

- **a11y:** move keyboard focus to nearest bin after deleting focused bin ([#2504](https://github.com/andymai/gridfinity-layout-tool/issues/2504)) ([0027a6d](https://github.com/andymai/gridfinity-layout-tool/commit/0027a6d331c5318e011fd16e4c35751720d107bc))

## [4.229.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.228.2...gridfinity-layout-tool-v4.229.0) (2026-07-09)

### Features

- **bin-designer:** add extra exterior wall height (collar) ([#2501](https://github.com/andymai/gridfinity-layout-tool/issues/2501)) ([8c34c61](https://github.com/andymai/gridfinity-layout-tool/commit/8c34c61b5a0a048afbd3cf5ea3ba231f9eb5d912))

## [4.228.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.228.1...gridfinity-layout-tool-v4.228.2) (2026-07-08)

### Bug Fixes

- **supporters:** also guard against empty indices in bake ([#2498](https://github.com/andymai/gridfinity-layout-tool/issues/2498)) ([3d66879](https://github.com/andymai/gridfinity-layout-tool/commit/3d668799ae354152cad5b34f294e7ba851b64aca))

## [4.228.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.228.0...gridfinity-layout-tool-v4.228.1) (2026-07-08)

### Bug Fixes

- **supporters:** fail bake loudly on empty mesh or edge data ([#2496](https://github.com/andymai/gridfinity-layout-tool/issues/2496)) ([48f42a5](https://github.com/andymai/gridfinity-layout-tool/commit/48f42a5fcbf00e18f25363b33eb4600b3c4887d9))

## [4.228.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.227.0...gridfinity-layout-tool-v4.228.0) (2026-07-08)

### Features

- **supporters:** draw real BREP edge lines, drop auto-rotate and ghost bin ([#2494](https://github.com/andymai/gridfinity-layout-tool/issues/2494)) ([a2435a6](https://github.com/andymai/gridfinity-layout-tool/commit/a2435a674e1cb9474c98de6e2a70f8ade78033c7))

## [4.227.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.226.1...gridfinity-layout-tool-v4.227.0) (2026-07-08)

### Features

- **supporters:** restyle scene to match the app and fix tab orientation ([#2492](https://github.com/andymai/gridfinity-layout-tool/issues/2492)) ([ed9ce9c](https://github.com/andymai/gridfinity-layout-tool/commit/ed9ce9c758383e5f6707d12ecde3eed0e8b6429b))

## [4.226.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.226.0...gridfinity-layout-tool-v4.226.1) (2026-07-08)

### Bug Fixes

- **bin-designer:** stop parameter panel from scrolling the whole page ([#2490](https://github.com/andymai/gridfinity-layout-tool/issues/2490)) ([c4150a2](https://github.com/andymai/gridfinity-layout-tool/commit/c4150a2d82479a01bce9058daf7a40b06affbad0))

## [4.226.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.225.0...gridfinity-layout-tool-v4.226.0) (2026-07-08)

### Features

- **supporters:** redesign page with real generated Gridfinity bin renders ([#2488](https://github.com/andymai/gridfinity-layout-tool/issues/2488)) ([3c22911](https://github.com/andymai/gridfinity-layout-tool/commit/3c229116029b09946b9240e64edf5abdcf134848))

## [4.225.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.224.2...gridfinity-layout-tool-v4.225.0) (2026-07-08)

### Features

- **bin-designer:** add extra lid height for tall lids over short bins ([#2486](https://github.com/andymai/gridfinity-layout-tool/issues/2486)) ([bc0a38d](https://github.com/andymai/gridfinity-layout-tool/commit/bc0a38df200403cb9aa68bcb841883bdc499060f))

## [4.224.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.224.1...gridfinity-layout-tool-v4.224.2) (2026-07-08)

### Bug Fixes

- **baseplate:** export puzzle connector fit sample as puzzle, not dovetail ([#2484](https://github.com/andymai/gridfinity-layout-tool/issues/2484)) ([f36f26b](https://github.com/andymai/gridfinity-layout-tool/commit/f36f26b27445d70779507338456e0625c703d26e))

## [4.224.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.224.0...gridfinity-layout-tool-v4.224.1) (2026-07-08)

### Bug Fixes

- **size:** measure Total JS for one locale, not all ten ([#2480](https://github.com/andymai/gridfinity-layout-tool/issues/2480)) ([3022c8f](https://github.com/andymai/gridfinity-layout-tool/commit/3022c8fe88940ad2025bef56870c3cc758566466))

## [4.224.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.223.0...gridfinity-layout-tool-v4.224.0) (2026-07-08)

### Features

- **supporters:** immersive WebGL redesign of the supporters page ([#2478](https://github.com/andymai/gridfinity-layout-tool/issues/2478)) ([5de39ef](https://github.com/andymai/gridfinity-layout-tool/commit/5de39ef36ba9b1dc1ed2466dd83e6edbf3bc4189))

## [4.223.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.222.0...gridfinity-layout-tool-v4.223.0) (2026-07-08)

### Features

- **supporters:** add supporters thank-you page ([#2476](https://github.com/andymai/gridfinity-layout-tool/issues/2476)) ([0c940bf](https://github.com/andymai/gridfinity-layout-tool/commit/0c940bf4d4e832a6ee5ae5406f53fdb311ccb7a7))

## [4.222.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.221.0...gridfinity-layout-tool-v4.222.0) (2026-07-07)

### Features

- **labs:** graduate 'Extend Bins into Drawer Margin' + full-flow e2e ([#2474](https://github.com/andymai/gridfinity-layout-tool/issues/2474)) ([1f19897](https://github.com/andymai/gridfinity-layout-tool/commit/1f19897651606ac7ca07885da74e7f34f249db20))

## [4.221.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.220.1...gridfinity-layout-tool-v4.221.0) (2026-07-07)

### Features

- **layout:** extend edge bins into the baseplate drawer margin (Labs) ([#2472](https://github.com/andymai/gridfinity-layout-tool/issues/2472)) ([35bf73a](https://github.com/andymai/gridfinity-layout-tool/commit/35bf73a1c62fced0ca6fcd44ab5041cd1ff01d55))

## [4.220.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.220.0...gridfinity-layout-tool-v4.220.1) (2026-07-07)

### Bug Fixes

- **bin-designer:** wire label color swatches into the swap-colors tool ([#2469](https://github.com/andymai/gridfinity-layout-tool/issues/2469)) ([f24f57b](https://github.com/andymai/gridfinity-layout-tool/commit/f24f57ba84a63360f59cf5dbfca5c1bdae45af4e))

## [4.220.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.219.0...gridfinity-layout-tool-v4.220.0) (2026-07-07)

### Features

- **grid-editor:** show baseplate drawer-fit margin in the layout view ([#2468](https://github.com/andymai/gridfinity-layout-tool/issues/2468)) ([f214fae](https://github.com/andymai/gridfinity-layout-tool/commit/f214fae63f7298fc66c30aed6509aeb32e0eab70))

### Bug Fixes

- **bin-designer:** make the Custom Cutouts editor overhang-aware ([#2467](https://github.com/andymai/gridfinity-layout-tool/issues/2467)) ([78e3405](https://github.com/andymai/gridfinity-layout-tool/commit/78e340570aa5dfea4cce3550676d9090fdd34bab))

## [4.219.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.218.0...gridfinity-layout-tool-v4.219.0) (2026-07-07)

### Features

- **bin-designer:** color controls for labels in the Label section ([#2465](https://github.com/andymai/gridfinity-layout-tool/issues/2465)) ([8cd0bd5](https://github.com/andymai/gridfinity-layout-tool/commit/8cd0bd59c7c86976c00fe5c53190e0dbb355b080))

## [4.218.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.217.0...gridfinity-layout-tool-v4.218.0) (2026-07-07)

### Features

- **bin-designer:** optional separate glue-on baseplate for stackable lids ([#2463](https://github.com/andymai/gridfinity-layout-tool/issues/2463)) ([ed12b24](https://github.com/andymai/gridfinity-layout-tool/commit/ed12b242d0e61c5c318283c1d34905e7bfdfe635))

## [4.217.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.216.0...gridfinity-layout-tool-v4.217.0) (2026-07-07)

### Features

- **bin-designer:** two-variable finger scoop with curved/straight styles ([#2459](https://github.com/andymai/gridfinity-layout-tool/issues/2459)) ([7b4ac94](https://github.com/andymai/gridfinity-layout-tool/commit/7b4ac9488a731807e2d5317ff750c8b6f7530127))

## [4.216.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.215.2...gridfinity-layout-tool-v4.216.0) (2026-07-05)

### Features

- **baseplate:** solid floor toggle for baseplates ([#2445](https://github.com/andymai/gridfinity-layout-tool/issues/2445)) ([abeb2e4](https://github.com/andymai/gridfinity-layout-tool/commit/abeb2e48df1d0f496879d01fb74379be04276a46))

## [4.215.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.215.1...gridfinity-layout-tool-v4.215.2) (2026-07-05)

### Bug Fixes

- **generation:** bump brepjs to 18.118.3 for overlapping-cutout color ([#2443](https://github.com/andymai/gridfinity-layout-tool/issues/2443)) ([#2448](https://github.com/andymai/gridfinity-layout-tool/issues/2448)) ([724de22](https://github.com/andymai/gridfinity-layout-tool/commit/724de2219645dd9483bdd97ef104a8a22ed5a494))

## [4.215.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.215.0...gridfinity-layout-tool-v4.215.1) (2026-07-04)

### Bug Fixes

- **bin-designer:** accept solid style on design import ([#2444](https://github.com/andymai/gridfinity-layout-tool/issues/2444)) ([#2446](https://github.com/andymai/gridfinity-layout-tool/issues/2446)) ([d0dede4](https://github.com/andymai/gridfinity-layout-tool/commit/d0dede4881ed1bc6f43eb389e4932b702443a21d))

## [4.215.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.214.0...gridfinity-layout-tool-v4.215.0) (2026-07-04)

### Features

- support non-square grid units for bins and baseplates ([#2438](https://github.com/andymai/gridfinity-layout-tool/issues/2438)) ([5f48ebf](https://github.com/andymai/gridfinity-layout-tool/commit/5f48ebf2f4a37033cd2fa2b3d92c32e71eed6c0d))

## [4.214.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.213.1...gridfinity-layout-tool-v4.214.0) (2026-07-04)

### Features

- **bin-designer:** shadow-board colors for custom cutouts ([#2440](https://github.com/andymai/gridfinity-layout-tool/issues/2440)) ([4dd403e](https://github.com/andymai/gridfinity-layout-tool/commit/4dd403e505b8572c6ca1cd27a4135bc4dde34d2e))

## [4.213.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.213.0...gridfinity-layout-tool-v4.213.1) (2026-07-03)

### Performance

- **bin-designer:** persist preview meshes across sessions ([#2436](https://github.com/andymai/gridfinity-layout-tool/issues/2436)) ([e2c63bb](https://github.com/andymai/gridfinity-layout-tool/commit/e2c63bb7a2d1f0014cd4293a4da6e7807e8be71a))

## [4.213.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.212.0...gridfinity-layout-tool-v4.213.0) (2026-07-03)

### Features

- **bin-inspector:** suggest a common bin size from its label ([#2434](https://github.com/andymai/gridfinity-layout-tool/issues/2434)) ([7f840eb](https://github.com/andymai/gridfinity-layout-tool/commit/7f840eb1960b365150da6c5b48950dd04ab52a9b))

## [4.212.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.211.3...gridfinity-layout-tool-v4.212.0) (2026-07-01)

### Features

- **baseplate:** distribute margin seam connectors one per grid cell ([#2427](https://github.com/andymai/gridfinity-layout-tool/issues/2427)) ([#2429](https://github.com/andymai/gridfinity-layout-tool/issues/2429)) ([619aba6](https://github.com/andymai/gridfinity-layout-tool/commit/619aba65744dc186dd4ebeb6e436d5a0fd118d03))

## [4.211.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.211.2...gridfinity-layout-tool-v4.211.3) (2026-07-01)

### Bug Fixes

- **baseplate:** align margin seam connector on corner rail segments ([#2427](https://github.com/andymai/gridfinity-layout-tool/issues/2427)) ([#2428](https://github.com/andymai/gridfinity-layout-tool/issues/2428)) ([506a278](https://github.com/andymai/gridfinity-layout-tool/commit/506a2788c7153ea3e9f603b96c3c6c259f557b06))

## [4.211.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.211.1...gridfinity-layout-tool-v4.211.2) (2026-07-01)

### Bug Fixes

- **bin-designer:** gate label tab on wall height, not unit count ([#2422](https://github.com/andymai/gridfinity-layout-tool/issues/2422)) ([#2425](https://github.com/andymai/gridfinity-layout-tool/issues/2425)) ([88f85b6](https://github.com/andymai/gridfinity-layout-tool/commit/88f85b6f617eaf296e6b623235fb1ddb24ee0ecb))

## [4.211.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.211.0...gridfinity-layout-tool-v4.211.1) (2026-07-01)

### Bug Fixes

- **baseplate:** margin connector must engage on the default dovetail style ([#2423](https://github.com/andymai/gridfinity-layout-tool/issues/2423)) ([557d7ff](https://github.com/andymai/gridfinity-layout-tool/commit/557d7ffd5f8d3adff40d0c59b57e9a49932b6057))

## [4.211.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.210.1...gridfinity-layout-tool-v4.211.0) (2026-07-01)

### Features

- **baseplate:** opt-in connectors for detachable margins ([#2414](https://github.com/andymai/gridfinity-layout-tool/issues/2414)) ([#2420](https://github.com/andymai/gridfinity-layout-tool/issues/2420)) ([c5f5836](https://github.com/andymai/gridfinity-layout-tool/commit/c5f58368585e38ab6d997232534a9fb74ea191ea))

## [4.210.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.210.0...gridfinity-layout-tool-v4.210.1) (2026-07-01)

### Bug Fixes

- **bin-designer:** stack-pitch readout + target-height solver ([#2416](https://github.com/andymai/gridfinity-layout-tool/issues/2416)) ([#2417](https://github.com/andymai/gridfinity-layout-tool/issues/2417)) ([3bd9616](https://github.com/andymai/gridfinity-layout-tool/commit/3bd9616c0cf24d4eeed6a6355ca389c505257917))

## [4.210.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.209.1...gridfinity-layout-tool-v4.210.0) (2026-06-30)

### Features

- batch-export whole layout (linked bins + baseplate) to a ZIP ([#2413](https://github.com/andymai/gridfinity-layout-tool/issues/2413)) ([937f08d](https://github.com/andymai/gridfinity-layout-tool/commit/937f08d75dd376b96e703fb597adc0e4b0050e7f))

## [4.209.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.209.0...gridfinity-layout-tool-v4.209.1) (2026-06-30)

### Bug Fixes

- **api:** replace deprecated Liveblocks FULL_ACCESS/READ_ACCESS scopes ([#2403](https://github.com/andymai/gridfinity-layout-tool/issues/2403)) ([6cfb216](https://github.com/andymai/gridfinity-layout-tool/commit/6cfb2160d481feabbd4cc1548d5d7ab1b8ec0557))

## [4.209.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.208.0...gridfinity-layout-tool-v4.209.0) (2026-06-30)

### Features

- **baseplate:** solid-fill option for half-grid leftover margin ([#2397](https://github.com/andymai/gridfinity-layout-tool/issues/2397)) ([#2400](https://github.com/andymai/gridfinity-layout-tool/issues/2400)) ([ebf6200](https://github.com/andymai/gridfinity-layout-tool/commit/ebf62005d41add775bac8ee5eecfc5da6579aabb))

## [4.208.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.207.1...gridfinity-layout-tool-v4.208.0) (2026-06-30)

### Features

- **baseplate:** detach margins into separate printable pieces ([#2392](https://github.com/andymai/gridfinity-layout-tool/issues/2392)) ([#2398](https://github.com/andymai/gridfinity-layout-tool/issues/2398)) ([97d339c](https://github.com/andymai/gridfinity-layout-tool/commit/97d339c2d3f97464135a82adcc124162d2c1acef))

## [4.207.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.207.0...gridfinity-layout-tool-v4.207.1) (2026-06-29)

### Bug Fixes

- **height:** clarify units and consolidate the mm height UI ([#2389](https://github.com/andymai/gridfinity-layout-tool/issues/2389)) ([069b819](https://github.com/andymai/gridfinity-layout-tool/commit/069b8195c6f6fd4aeada4cacacd79505fe5e5d01))

## [4.207.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.206.2...gridfinity-layout-tool-v4.207.0) (2026-06-29)

### Features

- **height:** enter bin and drawer height directly in mm ([#2385](https://github.com/andymai/gridfinity-layout-tool/issues/2385)) ([68a7684](https://github.com/andymai/gridfinity-layout-tool/commit/68a76848876d58939fd54314aa3f57e52c0a4136))

## [4.206.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.206.1...gridfinity-layout-tool-v4.206.2) (2026-06-29)

### Bug Fixes

- **baseplate:** keep half-grid margin fill on split plates ([#2386](https://github.com/andymai/gridfinity-layout-tool/issues/2386)) ([4e48cfe](https://github.com/andymai/gridfinity-layout-tool/commit/4e48cfe19200bdc3559403d92eec9861573f70af))

## [4.206.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.206.0...gridfinity-layout-tool-v4.206.1) (2026-06-28)

### Bug Fixes

- **baseplate:** half-grid draft preview no longer caps half-sockets ([#2380](https://github.com/andymai/gridfinity-layout-tool/issues/2380)) ([#2382](https://github.com/andymai/gridfinity-layout-tool/issues/2382)) ([e45be1e](https://github.com/andymai/gridfinity-layout-tool/commit/e45be1e4b4ae6bd9becf49da48068ea556fa3d24))

## [4.206.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.205.6...gridfinity-layout-tool-v4.206.0) (2026-06-28)

### Features

- **baseplate:** add half-grid margin fill mode ([#2378](https://github.com/andymai/gridfinity-layout-tool/issues/2378)) ([#2379](https://github.com/andymai/gridfinity-layout-tool/issues/2379)) ([c48a37f](https://github.com/andymai/gridfinity-layout-tool/commit/c48a37f42fccff2e621e15f60e3734cd88e8a19e))

## [4.205.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.205.5...gridfinity-layout-tool-v4.205.6) (2026-06-28)

### Bug Fixes

- **scoop:** cap auto scoop radius at MAX_SCOOP_RADIUS ([#2376](https://github.com/andymai/gridfinity-layout-tool/issues/2376)) ([20fc47c](https://github.com/andymai/gridfinity-layout-tool/commit/20fc47ced06684437b9aac8f79e49fccb8cb4841))

## [4.205.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.205.4...gridfinity-layout-tool-v4.205.5) (2026-06-27)

### Bug Fixes

- **bin-export:** tune timeout budget for heavy exports ([#2372](https://github.com/andymai/gridfinity-layout-tool/issues/2372)) ([e06632e](https://github.com/andymai/gridfinity-layout-tool/commit/e06632ec23d395bc0c83e2806bc6c6c7216eed4f))

## [4.205.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.205.3...gridfinity-layout-tool-v4.205.4) (2026-06-27)

### Bug Fixes

- **cqrs:** harden IndexedDB event store against transaction-lifetime and disk-full failures ([#2369](https://github.com/andymai/gridfinity-layout-tool/issues/2369)) ([ff38555](https://github.com/andymai/gridfinity-layout-tool/commit/ff38555fc0090a674fcbad3f38a8de1a755388f5))

## [4.205.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.205.2...gridfinity-layout-tool-v4.205.3) (2026-06-27)

### Bug Fixes

- **command-palette:** guard null CustomEvent detail when opening Settings ([#2367](https://github.com/andymai/gridfinity-layout-tool/issues/2367)) ([d469d2e](https://github.com/andymai/gridfinity-layout-tool/commit/d469d2ebd73d150c79a8b60f63a9fd8955a6202e))

## [4.205.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.205.1...gridfinity-layout-tool-v4.205.2) (2026-06-27)

### Bug Fixes

- **build:** set explicit Vite build target to support Safari 15 ([#2366](https://github.com/andymai/gridfinity-layout-tool/issues/2366)) ([ba1195d](https://github.com/andymai/gridfinity-layout-tool/commit/ba1195d5105f90fa4baf63b97133333a798e16aa))

## [4.205.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.205.0...gridfinity-layout-tool-v4.205.1) (2026-06-27)

### Bug Fixes

- **webgl:** dedupe context errors and harden GL capability probe ([#2363](https://github.com/andymai/gridfinity-layout-tool/issues/2363)) ([0bb7c2c](https://github.com/andymai/gridfinity-layout-tool/commit/0bb7c2c2d447ded3a6be12f135516835c0614d6e))

## [4.205.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.204.0...gridfinity-layout-tool-v4.205.0) (2026-06-25)

### Features

- **baseplate:** export one file per piece in split ZIPs ([#2360](https://github.com/andymai/gridfinity-layout-tool/issues/2360)) ([a06ed69](https://github.com/andymai/gridfinity-layout-tool/commit/a06ed6966903bcc491ff826074f0f0de20cad29f))

## [4.204.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.203.0...gridfinity-layout-tool-v4.204.0) (2026-06-24)

### Features

- **bin-designer:** off-board arrays + concave-mask recovery ([#2356](https://github.com/andymai/gridfinity-layout-tool/issues/2356)) ([bbca9e0](https://github.com/andymai/gridfinity-layout-tool/commit/bbca9e0462c14acef5f4f6fdbdb73c59c2eb1a0e))

## [4.203.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.202.6...gridfinity-layout-tool-v4.203.0) (2026-06-24)

### Features

- **bin-designer:** resize the bin from inside the cutout editor ([#2354](https://github.com/andymai/gridfinity-layout-tool/issues/2354)) ([2cefc35](https://github.com/andymai/gridfinity-layout-tool/commit/2cefc35dab360330eabf606ce703e29323025b4f))

## [4.202.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.202.5...gridfinity-layout-tool-v4.202.6) (2026-06-24)

### Performance

- **generation:** extend bin direct-mesh draft to magnet/screw bases ([#2334](https://github.com/andymai/gridfinity-layout-tool/issues/2334)) ([93d52b4](https://github.com/andymai/gridfinity-layout-tool/commit/93d52b417f43659e316dcc2c8af35b6dd37c2b34))

## [4.202.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.202.4...gridfinity-layout-tool-v4.202.5) (2026-06-24)

### Performance

- **generation:** instant direct-mesh draft for the bin preview ([#2334](https://github.com/andymai/gridfinity-layout-tool/issues/2334)) ([012d627](https://github.com/andymai/gridfinity-layout-tool/commit/012d627c5f40319096169a30fc6d3093ea5743da))

## [4.202.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.202.3...gridfinity-layout-tool-v4.202.4) (2026-06-24)

### Bug Fixes

- **wall-cutouts:** sync divider cutout alignment/offset/mm with outer walls ([#2347](https://github.com/andymai/gridfinity-layout-tool/issues/2347)) ([14525cb](https://github.com/andymai/gridfinity-layout-tool/commit/14525cb71b2dc53c4adbb0034c9d75d0a445f152))

## [4.202.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.202.2...gridfinity-layout-tool-v4.202.3) (2026-06-24)

### Performance

- **generation:** resume from a cached post-boolean body ([#2342](https://github.com/andymai/gridfinity-layout-tool/issues/2342)) ([0fdff68](https://github.com/andymai/gridfinity-layout-tool/commit/0fdff68319612c9b6e789c1b15c5fbd52b52090b))

## [4.202.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.202.1...gridfinity-layout-tool-v4.202.2) (2026-06-24)

### Performance

- **generation:** cache one cell-socket template and clone per cell ([#2340](https://github.com/andymai/gridfinity-layout-tool/issues/2340)) ([b4083da](https://github.com/andymai/gridfinity-layout-tool/commit/b4083da96a3b17baad9820c4849f29ac7d361bf8))

## [4.202.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.202.0...gridfinity-layout-tool-v4.202.1) (2026-06-24)

### Bug Fixes

- **bin-designer:** carry compartment labels on grid resize + read top-left first ([#2339](https://github.com/andymai/gridfinity-layout-tool/issues/2339)) ([63988f3](https://github.com/andymai/gridfinity-layout-tool/commit/63988f3dc4e051fb8381f00a58cae2f9c486c277))

## [4.202.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.201.6...gridfinity-layout-tool-v4.202.0) (2026-06-24)

### Features

- **bin-designer:** label compartments directly on the 2D grid ([#2331](https://github.com/andymai/gridfinity-layout-tool/issues/2331)) ([49f3ded](https://github.com/andymai/gridfinity-layout-tool/commit/49f3dedfaf4df65a824a8cb8f2b89b887caf2ae2))

## [4.201.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.201.5...gridfinity-layout-tool-v4.201.6) (2026-06-23)

### Bug Fixes

- **generation:** hard-reset wedged worker on generation timeout ([#2328](https://github.com/andymai/gridfinity-layout-tool/issues/2328)) ([9c12e6b](https://github.com/andymai/gridfinity-layout-tool/commit/9c12e6b6885fb29a0169b58e9a486f94a4f9799e))

## [4.201.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.201.4...gridfinity-layout-tool-v4.201.5) (2026-06-23)

### Bug Fixes

- **seo:** rework what-is-gridfinity title/meta for CTR + add SERP length guard ([#2324](https://github.com/andymai/gridfinity-layout-tool/issues/2324)) ([e34b27a](https://github.com/andymai/gridfinity-layout-tool/commit/e34b27a3394a3740f91ce70deb91d08427ddaad4))

## [4.201.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.201.3...gridfinity-layout-tool-v4.201.4) (2026-06-22)

### Bug Fixes

- **generation:** beef up split-bin wall connectors so they actually lock ([#2321](https://github.com/andymai/gridfinity-layout-tool/issues/2321)) ([2bebf79](https://github.com/andymai/gridfinity-layout-tool/commit/2bebf79991026aaae83aa527312fda5edbe1d566))

## [4.201.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.201.2...gridfinity-layout-tool-v4.201.3) (2026-06-22)

### Bug Fixes

- **generation:** solid skirt above the floor for honeycomb walls ([#2317](https://github.com/andymai/gridfinity-layout-tool/issues/2317)) ([#2319](https://github.com/andymai/gridfinity-layout-tool/issues/2319)) ([d6cd2a7](https://github.com/andymai/gridfinity-layout-tool/commit/d6cd2a73c6f65785f47ea6a6c893012f9fd73ba8))

## [4.201.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.201.1...gridfinity-layout-tool-v4.201.2) (2026-06-22)

### Bug Fixes

- **generation:** tighten brepkit edge angular tolerance to 0.01 rad ([#2312](https://github.com/andymai/gridfinity-layout-tool/issues/2312)) ([a336353](https://github.com/andymai/gridfinity-layout-tool/commit/a33635341ec62e1402fa34237762367defe8025e))

## [4.201.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.201.0...gridfinity-layout-tool-v4.201.1) (2026-06-22)

### Bug Fixes

- **generation:** pass radian angular tolerance to brepkit edge sampling ([#2310](https://github.com/andymai/gridfinity-layout-tool/issues/2310)) ([fdc2738](https://github.com/andymai/gridfinity-layout-tool/commit/fdc2738d4ebc6ac50da331b17b1c8cfe4ddf8329))

## [4.201.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.200.0...gridfinity-layout-tool-v4.201.0) (2026-06-21)

### Features

- **baseplate:** reset generator settings to defaults ([#2305](https://github.com/andymai/gridfinity-layout-tool/issues/2305)) ([8010583](https://github.com/andymai/gridfinity-layout-tool/commit/8010583c41dd2d81e850b576c10ee591cdbb7ccd))

## [4.200.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.199.0...gridfinity-layout-tool-v4.200.0) (2026-06-21)

### Features

- **baseplate:** smarter split — optimize for fewest build-plate loads ([#2303](https://github.com/andymai/gridfinity-layout-tool/issues/2303)) ([9fcd0c6](https://github.com/andymai/gridfinity-layout-tool/commit/9fcd0c6479b6525e2afff8803d2987eaed8b9c9f))

## [4.199.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.198.1...gridfinity-layout-tool-v4.199.0) (2026-06-21)

### Features

- **baseplate:** copies field for stack-print (print one layout N times) ([#2301](https://github.com/andymai/gridfinity-layout-tool/issues/2301)) ([5e223c0](https://github.com/andymai/gridfinity-layout-tool/commit/5e223c0ae7093a226f149291c43af22ebcf04739))

## [4.198.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.198.0...gridfinity-layout-tool-v4.198.1) (2026-06-21)

### Bug Fixes

- **bin-designer:** stop color-zones toggle from jumping the page to the bottom ([#2299](https://github.com/andymai/gridfinity-layout-tool/issues/2299)) ([60b6704](https://github.com/andymai/gridfinity-layout-tool/commit/60b6704c2701f14e1922fc914658358f36ce905f))

## [4.198.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.197.7...gridfinity-layout-tool-v4.198.0) (2026-06-20)

### Features

- **bin-designer:** color stacking lip by quadrant × band grid ([#2294](https://github.com/andymai/gridfinity-layout-tool/issues/2294)) ([181724b](https://github.com/andymai/gridfinity-layout-tool/commit/181724b819ac83edd47c05542065477889cb345e)), closes [#1654](https://github.com/andymai/gridfinity-layout-tool/issues/1654)

## [4.197.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.197.6...gridfinity-layout-tool-v4.197.7) (2026-06-20)

### Bug Fixes

- **split:** generate wall connectors on overhung split walls ([#2295](https://github.com/andymai/gridfinity-layout-tool/issues/2295)) ([50e440f](https://github.com/andymai/gridfinity-layout-tool/commit/50e440fdafc2cc52c13f5a6540d034c4faffcb25))

## [4.197.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.197.5...gridfinity-layout-tool-v4.197.6) (2026-06-20)

### Bug Fixes

- **seo:** trim what-is-gridfinity title and description to fit SERP limits ([#2292](https://github.com/andymai/gridfinity-layout-tool/issues/2292)) ([5fd26b1](https://github.com/andymai/gridfinity-layout-tool/commit/5fd26b141f0fd94c7d6dee0c50df897c40136b31))

## [4.197.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.197.4...gridfinity-layout-tool-v4.197.5) (2026-06-20)

### Bug Fixes

- **deps:** bump transitive undici to patched 6.27.0/7.28.0 ([#2290](https://github.com/andymai/gridfinity-layout-tool/issues/2290)) ([25090b2](https://github.com/andymai/gridfinity-layout-tool/commit/25090b20f62d458053a61b24c0e4412b2746f895))

## [4.197.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.197.3...gridfinity-layout-tool-v4.197.4) (2026-06-20)

### Bug Fixes

- **generation:** keep the label-tab shelf top tagged for multi-color ([#2288](https://github.com/andymai/gridfinity-layout-tool/issues/2288)) ([da8cc3a](https://github.com/andymai/gridfinity-layout-tool/commit/da8cc3aa6b773dc94fdfa8942772a7d8a8ff7c25))

## [4.197.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.197.2...gridfinity-layout-tool-v4.197.3) (2026-06-20)

### Bug Fixes

- **bin-designer:** paint the lid its zone color in the multi-color preview ([#2286](https://github.com/andymai/gridfinity-layout-tool/issues/2286)) ([1ca3fb8](https://github.com/andymai/gridfinity-layout-tool/commit/1ca3fb86800ba12836093bcde4b8858f67975a49))

## [4.197.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.197.1...gridfinity-layout-tool-v4.197.2) (2026-06-20)

### Bug Fixes

- **generation:** only blend divider ends genuinely adjacent to wall cutouts ([#2283](https://github.com/andymai/gridfinity-layout-tool/issues/2283)) ([a9d904e](https://github.com/andymai/gridfinity-layout-tool/commit/a9d904e1af18e6132c1a8e5557749ef550b0caf1))

## [4.197.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.197.0...gridfinity-layout-tool-v4.197.1) (2026-06-20)

### Bug Fixes

- **bin-designer:** align wall cutouts and handles to tilted dividers ([#2282](https://github.com/andymai/gridfinity-layout-tool/issues/2282)) ([f98339c](https://github.com/andymai/gridfinity-layout-tool/commit/f98339cd00d6227b3c3b3a11bcd24696303f5eed))

## [4.197.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.196.0...gridfinity-layout-tool-v4.197.0) (2026-06-20)

### Features

- **bin-designer:** choose which side the half-unit foot sits on ([#2279](https://github.com/andymai/gridfinity-layout-tool/issues/2279)) ([1431fca](https://github.com/andymai/gridfinity-layout-tool/commit/1431fca07463dae354861569e268dc9669b97d44))

## [4.196.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.195.5...gridfinity-layout-tool-v4.196.0) (2026-06-20)

### Features

- **cutouts:** improve label visibility and add fine-tuned placement ([#2277](https://github.com/andymai/gridfinity-layout-tool/issues/2277)) ([8c98508](https://github.com/andymai/gridfinity-layout-tool/commit/8c9850872aaa06b1c28f10ca31ff952f851d5fa7))

## [4.195.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.195.4...gridfinity-layout-tool-v4.195.5) (2026-06-19)

### Bug Fixes

- **baseplate:** align stacked plate connectors and warn when nothing stacks ([#2274](https://github.com/andymai/gridfinity-layout-tool/issues/2274)) ([d588949](https://github.com/andymai/gridfinity-layout-tool/commit/d58894981cd128eb44ff4ca31e0ed6a7187b8fd5))

## [4.195.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.195.3...gridfinity-layout-tool-v4.195.4) (2026-06-19)

### Bug Fixes

- **header:** tint reddit support icon with currentColor to match row ([#2272](https://github.com/andymai/gridfinity-layout-tool/issues/2272)) ([4b12a57](https://github.com/andymai/gridfinity-layout-tool/commit/4b12a5778989de7a6d9e5ae6b066eaca4caad02c))

## [4.195.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.195.2...gridfinity-layout-tool-v4.195.3) (2026-06-18)

### Bug Fixes

- **deps:** bump dompurify to 3.4.11 for GHSA-cmwh-pvxp-8882 ([#2268](https://github.com/andymai/gridfinity-layout-tool/issues/2268)) ([e2039c1](https://github.com/andymai/gridfinity-layout-tool/commit/e2039c176da972a2b20b782a3ebbe61915475dd9))

## [4.195.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.195.1...gridfinity-layout-tool-v4.195.2) (2026-06-18)

### Bug Fixes

- **export:** align export dialog bottom padding to design-system token ([#2266](https://github.com/andymai/gridfinity-layout-tool/issues/2266)) ([ead72a1](https://github.com/andymai/gridfinity-layout-tool/commit/ead72a19209fc071b7673b26a323909e7296bc67))

## [4.195.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.195.0...gridfinity-layout-tool-v4.195.1) (2026-06-18)

### Bug Fixes

- **baseplate:** make sidebar stack state format-aware ([#2264](https://github.com/andymai/gridfinity-layout-tool/issues/2264)) ([0f2f16f](https://github.com/andymai/gridfinity-layout-tool/commit/0f2f16f65354d91ea3676a0095d2df77326fc667))

## [4.195.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.194.0...gridfinity-layout-tool-v4.195.0) (2026-06-18)

### Features

- **seo:** de-cannibalize generator titles and rework underperforming snippets ([#2262](https://github.com/andymai/gridfinity-layout-tool/issues/2262)) ([c15a7db](https://github.com/andymai/gridfinity-layout-tool/commit/c15a7db16fcf66a30e9f4e98df770ca688a3ada8))

## [4.194.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.193.0...gridfinity-layout-tool-v4.194.0) (2026-06-18)

### Features

- **seo:** expand learn links and tune landing-page metadata ([#2260](https://github.com/andymai/gridfinity-layout-tool/issues/2260)) ([1f9c203](https://github.com/andymai/gridfinity-layout-tool/commit/1f9c2031327580ffcc624585142601b2290885f7))

## [4.193.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.192.1...gridfinity-layout-tool-v4.193.0) (2026-06-18)

### Features

- **engagement:** add r/gridfinity community links with impact framing ([#2258](https://github.com/andymai/gridfinity-layout-tool/issues/2258)) ([e0e9895](https://github.com/andymai/gridfinity-layout-tool/commit/e0e9895addc89f266d0a49cd416bafbbd6c25533))

## [4.192.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.192.0...gridfinity-layout-tool-v4.192.1) (2026-06-18)

### Bug Fixes

- **lid:** size lids to the overhang-expanded bin body ([#2255](https://github.com/andymai/gridfinity-layout-tool/issues/2255)) ([bd1f104](https://github.com/andymai/gridfinity-layout-tool/commit/bd1f104938c6ca07f38f56a305245e73a7684095))

## [4.192.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.191.0...gridfinity-layout-tool-v4.192.0) (2026-06-18)

### Features

- **baseplate:** add 'puzzle' locking connector style ([#2241](https://github.com/andymai/gridfinity-layout-tool/issues/2241)) ([#2246](https://github.com/andymai/gridfinity-layout-tool/issues/2246)) ([b78caa0](https://github.com/andymai/gridfinity-layout-tool/commit/b78caa012751e8b024d47b6c03f9397486e19895))

## [4.191.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.190.0...gridfinity-layout-tool-v4.191.0) (2026-06-18)

### Features

- **labs:** graduate vertical stack and design linking out of experimental ([#2253](https://github.com/andymai/gridfinity-layout-tool/issues/2253)) ([eca8a21](https://github.com/andymai/gridfinity-layout-tool/commit/eca8a21e61f3c2658fdabee30bddf26300d04720))

## [4.190.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.189.0...gridfinity-layout-tool-v4.190.0) (2026-06-18)

### Features

- **scan:** refine example, scan multiple tools per session, desktop cleanup ([#2251](https://github.com/andymai/gridfinity-layout-tool/issues/2251)) ([bb1dcde](https://github.com/andymai/gridfinity-layout-tool/commit/bb1dcde9e8b01bae5acc9d424009426e0980863c))

## [4.189.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.188.0...gridfinity-layout-tool-v4.189.0) (2026-06-18)

### Features

- **scan:** add real annotated example photo and on-device privacy note ([#2248](https://github.com/andymai/gridfinity-layout-tool/issues/2248)) ([7514ca8](https://github.com/andymai/gridfinity-layout-tool/commit/7514ca81a7787f8b98da56e5746e917aed7f3a86))

## [4.188.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.187.0...gridfinity-layout-tool-v4.188.0) (2026-06-18)

### Features

- **bin-designer:** non-bin item foundation + slanted tool rack (labs) ([#2247](https://github.com/andymai/gridfinity-layout-tool/issues/2247)) ([dcde999](https://github.com/andymai/gridfinity-layout-tool/commit/dcde99975af1b23acc81fbcfd80db00df63c8bf1))

## [4.187.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.186.0...gridfinity-layout-tool-v4.187.0) (2026-06-17)

### Features

- **scan:** fit clean Bézier curves to the tool outline ([#2238](https://github.com/andymai/gridfinity-layout-tool/issues/2238)) ([8ef61fb](https://github.com/andymai/gridfinity-layout-tool/commit/8ef61fbc5c9fb6686d2a6e8cbec7429412d10f51))

## [4.186.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.185.0...gridfinity-layout-tool-v4.186.0) (2026-06-17)

### Features

- **scan:** auto-symmetrize symmetric tool outlines (gated) ([#2237](https://github.com/andymai/gridfinity-layout-tool/issues/2237)) ([e64cb66](https://github.com/andymai/gridfinity-layout-tool/commit/e64cb668f7f12cb5fbae3a5b7d978ebdb89e5038))

## [4.185.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.184.4...gridfinity-layout-tool-v4.185.0) (2026-06-17)

### Features

- **scan:** sub-pixel tool trace from the soft confidence mask ([#2240](https://github.com/andymai/gridfinity-layout-tool/issues/2240)) ([42f6374](https://github.com/andymai/gridfinity-layout-tool/commit/42f6374330a33699944a72731aa066b9691146b8))

## [4.184.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.184.3...gridfinity-layout-tool-v4.184.4) (2026-06-17)

### Bug Fixes

- **scan:** don't mistake a card-shaped tool for the reference card ([#2235](https://github.com/andymai/gridfinity-layout-tool/issues/2235)) ([58bd345](https://github.com/andymai/gridfinity-layout-tool/commit/58bd3450ff5cd11e75c900979fa0430db6074b69))

## [4.184.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.184.2...gridfinity-layout-tool-v4.184.3) (2026-06-17)

### Bug Fixes

- **scan:** recover eroded-corner cards via min-area rectangle ([#2233](https://github.com/andymai/gridfinity-layout-tool/issues/2233)) ([8e9f9b0](https://github.com/andymai/gridfinity-layout-tool/commit/8e9f9b04a2b803c8f03d5c5c464f6d6d2123c740))

## [4.184.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.184.1...gridfinity-layout-tool-v4.184.2) (2026-06-17)

### Bug Fixes

- **scan:** detect color-neutral cards via chroma channel sweep ([#2230](https://github.com/andymai/gridfinity-layout-tool/issues/2230)) ([c90919b](https://github.com/andymai/gridfinity-layout-tool/commit/c90919b7065ba3eca42c00c6816d04b956464347))

## [4.184.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.184.0...gridfinity-layout-tool-v4.184.1) (2026-06-17)

### Bug Fixes

- **ui:** settings search icon sizing + cutout inspector hint spacing ([#2229](https://github.com/andymai/gridfinity-layout-tool/issues/2229)) ([9bbfda4](https://github.com/andymai/gridfinity-layout-tool/commit/9bbfda42ed20095113638e6c0c6fb9333b0b4c13))

## [4.184.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.8...gridfinity-layout-tool-v4.184.0) (2026-06-17)

### Features

- legible cutout labels + emboss option ([#2226](https://github.com/andymai/gridfinity-layout-tool/issues/2226)) ([3a0d1ae](https://github.com/andymai/gridfinity-layout-tool/commit/3a0d1ae6ef3b260c7c06d240f6800e4d5e6be262))

## [4.183.8](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.7...gridfinity-layout-tool-v4.183.8) (2026-06-17)

### Performance

- **baseplate:** cross-session IndexedDB cache for split-export pieces ([#2224](https://github.com/andymai/gridfinity-layout-tool/issues/2224)) ([eabcaae](https://github.com/andymai/gridfinity-layout-tool/commit/eabcaae8c49ef4e7b46c61b88ebf58f74a1643b3))

## [4.183.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.6...gridfinity-layout-tool-v4.183.7) (2026-06-17)

### Performance

- **baseplate:** dedupe geometrically-identical split pieces via corner signature ([#2221](https://github.com/andymai/gridfinity-layout-tool/issues/2221)) ([3064ef4](https://github.com/andymai/gridfinity-layout-tool/commit/3064ef46cecb55c00094327767e9c3cf09f75b4b))

## [4.183.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.5...gridfinity-layout-tool-v4.183.6) (2026-06-17)

### Performance

- **baseplate:** faster exports — simpler floor relief + coarser STL tessellation ([#2220](https://github.com/andymai/gridfinity-layout-tool/issues/2220)) ([f06634b](https://github.com/andymai/gridfinity-layout-tool/commit/f06634b3390e8c98d27098806a61be7e2dc89021))

## [4.183.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.4...gridfinity-layout-tool-v4.183.5) (2026-06-17)

### Performance

- **baseplate:** draft preview + defer BREP for large plates ([#2218](https://github.com/andymai/gridfinity-layout-tool/issues/2218)) ([d988b85](https://github.com/andymai/gridfinity-layout-tool/commit/d988b85344e7fdbf71e87cc54d3538918487e087))

## [4.183.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.3...gridfinity-layout-tool-v4.183.4) (2026-06-17)

### Performance

- **generation:** cache per-text glyph solids across compartments ([#2211](https://github.com/andymai/gridfinity-layout-tool/issues/2211)) ([08bfaf0](https://github.com/andymai/gridfinity-layout-tool/commit/08bfaf0b720a0eb77400153c6543d2487d804844))

## [4.183.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.2...gridfinity-layout-tool-v4.183.3) (2026-06-17)

### Bug Fixes

- **print:** SplitPreview crash on half-grid (fractional) bin dimensions ([#2213](https://github.com/andymai/gridfinity-layout-tool/issues/2213)) ([7a41252](https://github.com/andymai/gridfinity-layout-tool/commit/7a4125280905780ec8c6c39a6c921d1a6eb91854))

## [4.183.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.1...gridfinity-layout-tool-v4.183.2) (2026-06-17)

### Performance

- **generation:** linear font fit + memoized text metrics ([#2210](https://github.com/andymai/gridfinity-layout-tool/issues/2210)) ([877d4bd](https://github.com/andymai/gridfinity-layout-tool/commit/877d4bddd6c7e682ac4cf7cc0d3195b158dc6282))

## [4.183.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.183.0...gridfinity-layout-tool-v4.183.1) (2026-06-17)

### Performance

- **bin-designer:** defer compartment text commit to idle/blur ([#2209](https://github.com/andymai/gridfinity-layout-tool/issues/2209)) ([1f24220](https://github.com/andymai/gridfinity-layout-tool/commit/1f24220ba59926db6418e819841f87aee82956d7))

## [4.183.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.182.0...gridfinity-layout-tool-v4.183.0) (2026-06-17)

### Features

- **scan-capture:** sharper tool traces, clearer card status, safer scale ([#2207](https://github.com/andymai/gridfinity-layout-tool/issues/2207)) ([68b7d3c](https://github.com/andymai/gridfinity-layout-tool/commit/68b7d3cab54ae45be9df09e17f46137d051e1426))

## [4.182.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.181.0...gridfinity-layout-tool-v4.182.0) (2026-06-17)

### Features

- **baseplate:** stack-print retains dovetail connectors ([#2206](https://github.com/andymai/gridfinity-layout-tool/issues/2206)) ([da6c6aa](https://github.com/andymai/gridfinity-layout-tool/commit/da6c6aaa79a1cd7c658a14660d58bd651c22ad39))

## [4.181.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.180.0...gridfinity-layout-tool-v4.181.0) (2026-06-17)

### Features

- **bin-designer:** full fit parity (clearance + chamfer + scoop) for path cutouts ([#2204](https://github.com/andymai/gridfinity-layout-tool/issues/2204)) ([89dc283](https://github.com/andymai/gridfinity-layout-tool/commit/89dc283b3b637dfe33f29dae1e1be219da4e350d))

## [4.180.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.179.1...gridfinity-layout-tool-v4.180.0) (2026-06-17)

### Features

- **scan-capture:** tap-prompted ML tool segmentation + phone UX overhaul ([#2202](https://github.com/andymai/gridfinity-layout-tool/issues/2202)) ([d694922](https://github.com/andymai/gridfinity-layout-tool/commit/d694922e8b74a29760adc7a1cb75e5321d566b22))

## [4.179.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.179.0...gridfinity-layout-tool-v4.179.1) (2026-06-17)

### Bug Fixes

- **design-system:** restore card button styling regressed by button migration ([#2200](https://github.com/andymai/gridfinity-layout-tool/issues/2200)) ([c5708fc](https://github.com/andymai/gridfinity-layout-tool/commit/c5708fce7b9fbc924d6d377ba961cf6b6dfe8d4e))

## [4.179.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.178.1...gridfinity-layout-tool-v4.179.0) (2026-06-16)

### Features

- **bin-designer:** scan a tool with your phone to create a cutout ([#2197](https://github.com/andymai/gridfinity-layout-tool/issues/2197)) ([ea31d79](https://github.com/andymai/gridfinity-layout-tool/commit/ea31d79d9d11a56b5838697436ebb279a9a00959))

## [4.178.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.178.0...gridfinity-layout-tool-v4.178.1) (2026-06-16)

### Performance

- **generation:** cache deferred socket tessellation across edits ([#2194](https://github.com/andymai/gridfinity-layout-tool/issues/2194)) ([3e8e08f](https://github.com/andymai/gridfinity-layout-tool/commit/3e8e08f0d2ec4e68506d4b4eccc38100ac9c1521))

## [4.178.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.177.1...gridfinity-layout-tool-v4.178.0) (2026-06-15)

### Features

- **baseplate:** stack-print UX polish ([#2186](https://github.com/andymai/gridfinity-layout-tool/issues/2186)) ([407785b](https://github.com/andymai/gridfinity-layout-tool/commit/407785b00bc12a27b2c9d87c6fd53e83256e2c42))

## [4.177.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.177.0...gridfinity-layout-tool-v4.177.1) (2026-06-15)

### Bug Fixes

- **deps:** bump protobufjs to 7.6.3 for GHSA-wcpc-wj8m-hjx6 and GHSA-f38q-mgvj-vph7 ([#2183](https://github.com/andymai/gridfinity-layout-tool/issues/2183)) ([f06fd71](https://github.com/andymai/gridfinity-layout-tool/commit/f06fd711acc7a25e2076afca6ef67e16c5268d74))

## [4.177.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.176.1...gridfinity-layout-tool-v4.177.0) (2026-06-15)

### Features

- **export:** grant exports a far higher timeout ceiling ([#2181](https://github.com/andymai/gridfinity-layout-tool/issues/2181)) ([b854db6](https://github.com/andymai/gridfinity-layout-tool/commit/b854db6923f737756fa6162446f4e3c41f05fb72))

## [4.176.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.176.0...gridfinity-layout-tool-v4.176.1) (2026-06-15)

### Bug Fixes

- **deps:** resolve dompurify, js-yaml, and @babel/core security alerts ([#2180](https://github.com/andymai/gridfinity-layout-tool/issues/2180)) ([62b7e22](https://github.com/andymai/gridfinity-layout-tool/commit/62b7e22a97c81feaf3f233a530c7b021d1415e48))

## [4.176.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.175.0...gridfinity-layout-tool-v4.176.0) (2026-06-15)

### Features

- **bin-designer:** lightweight floor option ([#2177](https://github.com/andymai/gridfinity-layout-tool/issues/2177)) ([5e03b0f](https://github.com/andymai/gridfinity-layout-tool/commit/5e03b0f254951fe1c006405dadc2142b8c26c806))

## [4.175.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.174.2...gridfinity-layout-tool-v4.175.0) (2026-06-15)

### Features

- **baseplate:** document multi-material separation for vertical stacks ([#2176](https://github.com/andymai/gridfinity-layout-tool/issues/2176)) ([32a464c](https://github.com/andymai/gridfinity-layout-tool/commit/32a464cc9a77aae2f983d75e22f5e0b27ad91b4a))

## [4.174.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.174.1...gridfinity-layout-tool-v4.174.2) (2026-06-15)

### Bug Fixes

- tighten grid-size stepper and stacked-baseplate preview spacing ([#2174](https://github.com/andymai/gridfinity-layout-tool/issues/2174)) ([d918f95](https://github.com/andymai/gridfinity-layout-tool/commit/d918f95278d1a58b28657d3a0dc7aa9245dd3384))

## [4.174.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.174.0...gridfinity-layout-tool-v4.174.1) (2026-06-15)

### Bug Fixes

- **sidebar:** non-sticky footer, trim attribution, and dev content-route parity ([#2172](https://github.com/andymai/gridfinity-layout-tool/issues/2172)) ([119e29c](https://github.com/andymai/gridfinity-layout-tool/commit/119e29c52bac62054893e02c930e140b19a70a3d))

## [4.174.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.173.1...gridfinity-layout-tool-v4.174.0) (2026-06-15)

### Features

- **baseplate:** refine generator panel, connectors, and stack/fit-sample exports ([#2169](https://github.com/andymai/gridfinity-layout-tool/issues/2169)) ([a58015c](https://github.com/andymai/gridfinity-layout-tool/commit/a58015caa398e6c5fc686f4c4adb091121570e1f))

## [4.173.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.173.0...gridfinity-layout-tool-v4.173.1) (2026-06-15)

### Bug Fixes

- **baseplate:** snap-clip resists pull-apart via seam-side retaining wall ([#2162](https://github.com/andymai/gridfinity-layout-tool/issues/2162)) ([a421808](https://github.com/andymai/gridfinity-layout-tool/commit/a421808b8e7166da5a7b7027797b58e06dbe3782))

## [4.173.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.172.1...gridfinity-layout-tool-v4.173.0) (2026-06-15)

### Features

- **baseplate:** match bin designer edgeline quality in 3D preview ([#2160](https://github.com/andymai/gridfinity-layout-tool/issues/2160)) ([228faa1](https://github.com/andymai/gridfinity-layout-tool/commit/228faa132dab36efe2c5923fb70f17c88918c7b3))

## [4.172.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.172.0...gridfinity-layout-tool-v4.172.1) (2026-06-15)

### Bug Fixes

- **bin-designer:** make overhang, multi-color & lid feature toggles; sidebar polish ([#2158](https://github.com/andymai/gridfinity-layout-tool/issues/2158)) ([56a0963](https://github.com/andymai/gridfinity-layout-tool/commit/56a0963a5807c1e258b2c2ad7480305f1ce421bd))

## [4.172.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.171.2...gridfinity-layout-tool-v4.172.0) (2026-06-15)

### Features

- **baseplate:** move nozzle size into connector controls, externalize fit offset unit ([#2155](https://github.com/andymai/gridfinity-layout-tool/issues/2155)) ([03fe1c6](https://github.com/andymai/gridfinity-layout-tool/commit/03fe1c64d832cb0f67ad4ff473fa2da187bf7644))

## [4.171.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.171.1...gridfinity-layout-tool-v4.171.2) (2026-06-15)

### Bug Fixes

- **baseplate:** fix stack preview dark background + letterboxing ([#2154](https://github.com/andymai/gridfinity-layout-tool/issues/2154)) ([36515e8](https://github.com/andymai/gridfinity-layout-tool/commit/36515e819bf19e81b7860b8d889d2aae5678dd43))

## [4.171.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.171.0...gridfinity-layout-tool-v4.171.1) (2026-06-15)

### Bug Fixes

- **i18n:** allowlist nb 'plate' singular to unblock main Quality ([#2151](https://github.com/andymai/gridfinity-layout-tool/issues/2151)) ([f8496f9](https://github.com/andymai/gridfinity-layout-tool/commit/f8496f95ada78e6821ce957022a3f26a49abb322))

## [4.171.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.170.0...gridfinity-layout-tool-v4.171.0) (2026-06-15)

### Features

- **baseplate:** add stack-printable baseplates ([#2149](https://github.com/andymai/gridfinity-layout-tool/issues/2149)) ([01e3db2](https://github.com/andymai/gridfinity-layout-tool/commit/01e3db266900b6c3b1e1fa95ad73d60474ce95b2))

## [4.170.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.169.1...gridfinity-layout-tool-v4.170.0) (2026-06-14)

### Features

- **settings:** redesign settings modal — DS Dialog, grouped tabs, search, per-section reset ([#2147](https://github.com/andymai/gridfinity-layout-tool/issues/2147)) ([7bd34c4](https://github.com/andymai/gridfinity-layout-tool/commit/7bd34c44f38fea1165ae33a3d8f37d95117e3dc8))

## [4.169.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.169.0...gridfinity-layout-tool-v4.169.1) (2026-06-14)

### Bug Fixes

- **stepper:** stretch solo steppers to full width ([#2145](https://github.com/andymai/gridfinity-layout-tool/issues/2145)) ([16a810c](https://github.com/andymai/gridfinity-layout-tool/commit/16a810c16be454197a27dc8e6bfc2e63acfafefa))

## [4.169.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.168.2...gridfinity-layout-tool-v4.169.0) (2026-06-14)

### Features

- **bin-designer:** show compartment grid at true bin proportions (fixes stepper overlap) ([#2143](https://github.com/andymai/gridfinity-layout-tool/issues/2143)) ([1fabd57](https://github.com/andymai/gridfinity-layout-tool/commit/1fabd571fce6a6a6cb923386b20e68b2f3194bb9))

## [4.168.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.168.1...gridfinity-layout-tool-v4.168.2) (2026-06-14)

### Performance

- **bundle:** cut eager initial JS 904→353KB by lazy-loading the 3D + collab stacks ([#2141](https://github.com/andymai/gridfinity-layout-tool/issues/2141)) ([401cd6d](https://github.com/andymai/gridfinity-layout-tool/commit/401cd6d5361b3af4d369948911b45dd1de2e2cd8))

## [4.168.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.168.0...gridfinity-layout-tool-v4.168.1) (2026-06-13)

### Bug Fixes

- **deps:** force esbuild to 0.28.1 to clear OSV advisories ([#2138](https://github.com/andymai/gridfinity-layout-tool/issues/2138)) ([b8a4ae7](https://github.com/andymai/gridfinity-layout-tool/commit/b8a4ae7724688e71291ac6e01dcfe0364cc008af))

## [4.168.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.167.3...gridfinity-layout-tool-v4.168.0) (2026-06-13)

### Features

- **design-system:** add fullWidth variant to Stepper ([#2136](https://github.com/andymai/gridfinity-layout-tool/issues/2136)) ([c25d2fa](https://github.com/andymai/gridfinity-layout-tool/commit/c25d2fa6f6c61c1492df7692ee3025f8a29bed28))

## [4.167.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.167.2...gridfinity-layout-tool-v4.167.3) (2026-06-13)

### Bug Fixes

- **generation:** raise generation timeout ceiling to 3 min ([#2132](https://github.com/andymai/gridfinity-layout-tool/issues/2132)) ([7e476cd](https://github.com/andymai/gridfinity-layout-tool/commit/7e476cd26c0b87e4c3d08be92ffe84bf22eb565b))

## [4.167.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.167.1...gridfinity-layout-tool-v4.167.2) (2026-06-12)

### Bug Fixes

- **label-tabs:** trim tab corners flush with the bin's rounded outer wall ([#2122](https://github.com/andymai/gridfinity-layout-tool/issues/2122)) ([a5e10b5](https://github.com/andymai/gridfinity-layout-tool/commit/a5e10b5f0a196d3ce0b8c8566cdd78fc2f7f3a41))

## [4.167.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.167.0...gridfinity-layout-tool-v4.167.1) (2026-06-12)

### Bug Fixes

- **baseplate:** relieve split dovetail tongues from neighbour sockets ([#2119](https://github.com/andymai/gridfinity-layout-tool/issues/2119)) ([ed40dae](https://github.com/andymai/gridfinity-layout-tool/commit/ed40dae23e0338f19931cdb8c967f83c95b972ac))

## [4.167.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.166.0...gridfinity-layout-tool-v4.167.0) (2026-06-12)

### Features

- **design-system:** add 16 primitives and extend dialog compound component ([#2111](https://github.com/andymai/gridfinity-layout-tool/issues/2111)) ([ca73706](https://github.com/andymai/gridfinity-layout-tool/commit/ca737069cef9694e8c67f7709911744d98caaac6))

## [4.166.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.165.0...gridfinity-layout-tool-v4.166.0) (2026-06-12)

### Features

- **bin-designer:** surface "default for new bins" across discovery points ([#2114](https://github.com/andymai/gridfinity-layout-tool/issues/2114)) ([d1e851b](https://github.com/andymai/gridfinity-layout-tool/commit/d1e851b312097b2c611b44cbdb8fa1dc9be88cb5))

## [4.165.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.164.1...gridfinity-layout-tool-v4.165.0) (2026-06-12)

### Features

- **bin-designer:** set current settings as default for new bins ([#2112](https://github.com/andymai/gridfinity-layout-tool/issues/2112)) ([29a81d1](https://github.com/andymai/gridfinity-layout-tool/commit/29a81d1ff91bda4550b551a9c2140b94fb61a369))

## [4.164.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.164.0...gridfinity-layout-tool-v4.164.1) (2026-06-12)

### Bug Fixes

- **bin-designer:** keep scoop and label support inside the rounded bin corners ([#2109](https://github.com/andymai/gridfinity-layout-tool/issues/2109)) ([2dd27ba](https://github.com/andymai/gridfinity-layout-tool/commit/2dd27ba7b9fc9e8118c8f309a8d25eb456dcd598))

## [4.164.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.163.1...gridfinity-layout-tool-v4.164.0) (2026-06-11)

### Features

- **bin-designer:** unify compartment sizing into one size-led panel ([#2107](https://github.com/andymai/gridfinity-layout-tool/issues/2107)) ([70b1de7](https://github.com/andymai/gridfinity-layout-tool/commit/70b1de78fddc1d5eedd38a4c57bf0111b2218156))

## [4.163.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.163.0...gridfinity-layout-tool-v4.163.1) (2026-06-11)

### Bug Fixes

- **bin-designer:** keep stacking lip on split custom-shape and overhung bins ([#2105](https://github.com/andymai/gridfinity-layout-tool/issues/2105)) ([7fb37a6](https://github.com/andymai/gridfinity-layout-tool/commit/7fb37a61792d1cd553e8495fd428ae74712d99d5))

## [4.163.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.162.0...gridfinity-layout-tool-v4.163.0) (2026-06-11)

### Features

- **baseplate:** expose fractional edge controls in baseplate generator ([#2102](https://github.com/andymai/gridfinity-layout-tool/issues/2102)) ([c554695](https://github.com/andymai/gridfinity-layout-tool/commit/c554695062421c04b2a064ce13b1506475053cc4))

## [4.162.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.161.1...gridfinity-layout-tool-v4.162.0) (2026-06-11)

### Features

- **bin-designer:** show compartment dimensions in mm and tile by size ([#2101](https://github.com/andymai/gridfinity-layout-tool/issues/2101)) ([fd004e3](https://github.com/andymai/gridfinity-layout-tool/commit/fd004e3aef51563f7f273fecb31adc6ea8a6afe1))

## [4.161.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.161.0...gridfinity-layout-tool-v4.161.1) (2026-06-11)

### Bug Fixes

- **bin-designer:** address divider-height review comments ([#2099](https://github.com/andymai/gridfinity-layout-tool/issues/2099)) ([b699765](https://github.com/andymai/gridfinity-layout-tool/commit/b6997652bb8420ebf563fc72e30a402e350971e3))

## [4.161.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.160.1...gridfinity-layout-tool-v4.161.0) (2026-06-11)

### Features

- **bin-designer:** add interior divider height control ([#2097](https://github.com/andymai/gridfinity-layout-tool/issues/2097)) ([72c119e](https://github.com/andymai/gridfinity-layout-tool/commit/72c119ea20c5ee426bcb2b7027d79c098a5ea1b3))

## [4.160.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.160.0...gridfinity-layout-tool-v4.160.1) (2026-06-10)

### Bug Fixes

- **shell:** simplify version badge link to /releases ([#2095](https://github.com/andymai/gridfinity-layout-tool/issues/2095)) ([10601d9](https://github.com/andymai/gridfinity-layout-tool/commit/10601d9425b958ada0a518358ab13277ef347e72))

## [4.160.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.159.1...gridfinity-layout-tool-v4.160.0) (2026-06-10)

### Features

- **shell:** unify attribution footer across layout, bin designer, and baseplate ([#2091](https://github.com/andymai/gridfinity-layout-tool/issues/2091)) ([3d1905e](https://github.com/andymai/gridfinity-layout-tool/commit/3d1905ee848b9e7de6293d59c54439fa79d39c12))

## [4.159.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.159.0...gridfinity-layout-tool-v4.159.1) (2026-06-10)

### Bug Fixes

- **export:** watertight STL for scoop, magnet+feature, chamfer, and handle bins ([#2085](https://github.com/andymai/gridfinity-layout-tool/issues/2085)) ([#2088](https://github.com/andymai/gridfinity-layout-tool/issues/2088)) ([3c1ad13](https://github.com/andymai/gridfinity-layout-tool/commit/3c1ad13d19aa61282c9f00e6c10522bb7cdacac6))

## [4.159.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.158.0...gridfinity-layout-tool-v4.159.0) (2026-06-10)

### Features

- **shell:** display app version in sidebar and mobile settings footer ([#2089](https://github.com/andymai/gridfinity-layout-tool/issues/2089)) ([ccd4fca](https://github.com/andymai/gridfinity-layout-tool/commit/ccd4fcadf53f209934f2c922ede6c5dc1e2ae2f6)), closes [#2087](https://github.com/andymai/gridfinity-layout-tool/issues/2087)

### Bug Fixes

- **export:** make scoop/label-tab STL exports watertight ([#2086](https://github.com/andymai/gridfinity-layout-tool/issues/2086)) ([7d935bc](https://github.com/andymai/gridfinity-layout-tool/commit/7d935bc55a95ce3f3ed731203339525f9d73b12a))

## [4.158.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.157.0...gridfinity-layout-tool-v4.158.0) (2026-06-10)

### Features

- **rightpanel:** add nozzle size input to the desktop print list ([#2082](https://github.com/andymai/gridfinity-layout-tool/issues/2082)) ([2f5d8f8](https://github.com/andymai/gridfinity-layout-tool/commit/2f5d8f882fd327b27244f17f121a46f2eed8ae39))

## [4.157.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.156.0...gridfinity-layout-tool-v4.157.0) (2026-06-10)

### Features

- **connectors:** make split/baseplate connectors print on wider nozzles ([#2080](https://github.com/andymai/gridfinity-layout-tool/issues/2080)) ([54e9a7f](https://github.com/andymai/gridfinity-layout-tool/commit/54e9a7f4c4fccb24ad8d45b921872305e16688c6))

## [4.156.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.155.6...gridfinity-layout-tool-v4.156.0) (2026-06-10)

### Features

- **seo:** real product imagery, per-route meta, and four keyword landing pages ([#2078](https://github.com/andymai/gridfinity-layout-tool/issues/2078)) ([451d634](https://github.com/andymai/gridfinity-layout-tool/commit/451d6340847b12fe14e2d71304f569e564a7872c))

## [4.155.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.155.5...gridfinity-layout-tool-v4.155.6) (2026-06-09)

### Bug Fixes

- **preview:** build a fuse-free lip for the Manifold draft ([#2076](https://github.com/andymai/gridfinity-layout-tool/issues/2076)) ([f6147fb](https://github.com/andymai/gridfinity-layout-tool/commit/f6147fb33a8422d491807329525648dfcd9a43e6))

## [4.155.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.155.4...gridfinity-layout-tool-v4.155.5) (2026-06-09)

### Bug Fixes

- **split:** clean split draft preview edges and skip redundant drafts ([#2073](https://github.com/andymai/gridfinity-layout-tool/issues/2073)) ([0bcbeef](https://github.com/andymai/gridfinity-layout-tool/commit/0bcbeef1dcdc8fb43a524c148d8ca2b7b3bedddc))

## [4.155.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.155.3...gridfinity-layout-tool-v4.155.4) (2026-06-08)

### Performance

- **split:** render a Manifold draft split on the leading edge ([#2071](https://github.com/andymai/gridfinity-layout-tool/issues/2071)) ([ddb84e7](https://github.com/andymai/gridfinity-layout-tool/commit/ddb84e7a6152243e81434ebdcb359906f1f823d7))

## [4.155.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.155.2...gridfinity-layout-tool-v4.155.3) (2026-06-08)

### Performance

- **split:** cut only each worker's assigned pieces ([#2069](https://github.com/andymai/gridfinity-layout-tool/issues/2069)) ([b1adcd3](https://github.com/andymai/gridfinity-layout-tool/commit/b1adcd36db6e78d3ee6c8408ea9c7174b730fa19))

## [4.155.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.155.1...gridfinity-layout-tool-v4.155.2) (2026-06-08)

### Bug Fixes

- **cutouts:** circle cutouts with a chamfer or oval size now cut in 3D ([#2067](https://github.com/andymai/gridfinity-layout-tool/issues/2067)) ([fbe0e05](https://github.com/andymai/gridfinity-layout-tool/commit/fbe0e05d30b1ed68fbec0c7f4090d091a43f3c42))

## [4.155.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.155.0...gridfinity-layout-tool-v4.155.1) (2026-06-08)

### Bug Fixes

- **print-export:** correct filament & print-time estimates (were too high) ([#2065](https://github.com/andymai/gridfinity-layout-tool/issues/2065)) ([6208360](https://github.com/andymai/gridfinity-layout-tool/commit/62083601c6dde221faf04fa503638bf76084fe5b))

## [4.155.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.154.0...gridfinity-layout-tool-v4.155.0) (2026-06-08)

### Features

- **baseplate:** connector fit-sample test print ([#2059](https://github.com/andymai/gridfinity-layout-tool/issues/2059)) ([5e724b4](https://github.com/andymai/gridfinity-layout-tool/commit/5e724b4865c2e4594c26633d8d027392db24d8ea))

## [4.154.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.153.3...gridfinity-layout-tool-v4.154.0) (2026-06-08)

### Features

- **baseplate:** snap-together clip connectors ([#1610](https://github.com/andymai/gridfinity-layout-tool/issues/1610)) ([#2055](https://github.com/andymai/gridfinity-layout-tool/issues/2055)) ([39de331](https://github.com/andymai/gridfinity-layout-tool/commit/39de33121d3159798dc565d557d9631534dbf769))

## [4.153.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.153.2...gridfinity-layout-tool-v4.153.3) (2026-06-08)

### Bug Fixes

- **generation:** footprint-aware timeout budget + relax large-bin lip tessellation ([#2056](https://github.com/andymai/gridfinity-layout-tool/issues/2056)) ([2381109](https://github.com/andymai/gridfinity-layout-tool/commit/23811096a4eaa98c84e893ac2e568c78c9110ee6))

## [4.153.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.153.1...gridfinity-layout-tool-v4.153.2) (2026-06-07)

### Bug Fixes

- **export:** recover STL exports that OCCT's writer rejects ([#2051](https://github.com/andymai/gridfinity-layout-tool/issues/2051)) ([3c53ded](https://github.com/andymai/gridfinity-layout-tool/commit/3c53dedd50c02a215ca5114b099de734d4925b49))

## [4.153.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.153.0...gridfinity-layout-tool-v4.153.1) (2026-06-07)

### Bug Fixes

- **preview:** degrade gracefully when WebGL context creation fails ([#2052](https://github.com/andymai/gridfinity-layout-tool/issues/2052)) ([a594fed](https://github.com/andymai/gridfinity-layout-tool/commit/a594fedde904bfb5423a034ba811c16f03117a97))

## [4.153.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.152.2...gridfinity-layout-tool-v4.153.0) (2026-06-07)

### Features

- **pwa:** self-heal stale bundles on refresh/revisit ([#2049](https://github.com/andymai/gridfinity-layout-tool/issues/2049)) ([e7c4897](https://github.com/andymai/gridfinity-layout-tool/commit/e7c489732935b2fee088dd8c28001d47fe372eca))

## [4.152.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.152.1...gridfinity-layout-tool-v4.152.2) (2026-06-07)

### Bug Fixes

- **generation:** bump occt-wasm to 3.3.0 for Safari/iOS engine load ([#2045](https://github.com/andymai/gridfinity-layout-tool/issues/2045)) ([81dd719](https://github.com/andymai/gridfinity-layout-tool/commit/81dd71928bc6ff853cd72758612fe8fbaf60daf5))

## [4.152.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.152.0...gridfinity-layout-tool-v4.152.1) (2026-06-07)

### Bug Fixes

- **bin-designer:** gate angled dividers behind advanced opt-in ([#2046](https://github.com/andymai/gridfinity-layout-tool/issues/2046)) ([60e5ea3](https://github.com/andymai/gridfinity-layout-tool/commit/60e5ea379cbbe911a151683e6fbd03bd8a7d76a7))

## [4.152.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.151.2...gridfinity-layout-tool-v4.152.0) (2026-06-06)

### Features

- revamp Ko-fi support prompts in header and export flow ([#2042](https://github.com/andymai/gridfinity-layout-tool/issues/2042)) ([02ed517](https://github.com/andymai/gridfinity-layout-tool/commit/02ed517880833eff34f9aba63d0615f7be94850a))

## [4.151.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.151.1...gridfinity-layout-tool-v4.151.2) (2026-06-06)

### Bug Fixes

- **generation:** surface 3D engine load failures and restore kernel-perf metric ([#2040](https://github.com/andymai/gridfinity-layout-tool/issues/2040)) ([0ce40eb](https://github.com/andymai/gridfinity-layout-tool/commit/0ce40eb86b89b33b9d30600cf4d3209bcd58c178))

## [4.151.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.151.0...gridfinity-layout-tool-v4.151.1) (2026-06-06)

### Bug Fixes

- **cqrs:** build mutations over a live commandBus shim to survive chunk-cycle races ([#2038](https://github.com/andymai/gridfinity-layout-tool/issues/2038)) ([a50f975](https://github.com/andymai/gridfinity-layout-tool/commit/a50f975c61e928f0da7b50d273f3c83c1e5d2824))

## [4.151.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.150.1...gridfinity-layout-tool-v4.151.0) (2026-06-06)

### Features

- match manifold draft edge lines to occt-wasm ([#2036](https://github.com/andymai/gridfinity-layout-tool/issues/2036)) ([391e46b](https://github.com/andymai/gridfinity-layout-tool/commit/391e46b3e9f1efde997e89b7c507e06e2908d2af))

## [4.150.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.150.0...gridfinity-layout-tool-v4.150.1) (2026-06-06)

### Bug Fixes

- **bin-designer:** make panel buttons read as buttons ([#2034](https://github.com/andymai/gridfinity-layout-tool/issues/2034)) ([84181b3](https://github.com/andymai/gridfinity-layout-tool/commit/84181b39a959fe5d87214216908a658a729e8aba))

## [4.150.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.149.0...gridfinity-layout-tool-v4.150.0) (2026-06-05)

### Features

- **bin-designer:** unify wall-cutout and handle panel UI ([#2032](https://github.com/andymai/gridfinity-layout-tool/issues/2032)) ([659ed48](https://github.com/andymai/gridfinity-layout-tool/commit/659ed48445f22af7b0ccc6e352fff0df9891ad6c))

## [4.149.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.148.0...gridfinity-layout-tool-v4.149.0) (2026-06-05)

### Features

- **baseplate:** adjustable connector fit offset ([#2024](https://github.com/andymai/gridfinity-layout-tool/issues/2024)) ([#2030](https://github.com/andymai/gridfinity-layout-tool/issues/2030)) ([ab6bbe5](https://github.com/andymai/gridfinity-layout-tool/commit/ab6bbe5ef07871b6ecaef7ff158956ba7a98b7fa))

## [4.148.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.147.0...gridfinity-layout-tool-v4.148.0) (2026-06-05)

### Features

- **export:** determinate progress bar instead of a spinner ([#2028](https://github.com/andymai/gridfinity-layout-tool/issues/2028)) ([3f1e970](https://github.com/andymai/gridfinity-layout-tool/commit/3f1e970a450d936c2147364112f4b030014a8b9e))

## [4.147.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.146.1...gridfinity-layout-tool-v4.147.0) (2026-06-05)

### Features

- **bin-designer:** remove broken u-shape handle; segment shape & side selectors ([#2026](https://github.com/andymai/gridfinity-layout-tool/issues/2026)) ([83c8729](https://github.com/andymai/gridfinity-layout-tool/commit/83c87295a83f1ea1e6f927995561ce65a7cd4802))

## [4.146.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.146.0...gridfinity-layout-tool-v4.146.1) (2026-06-05)

### Performance

- **generation:** defer base-socket fuse to export for faster cold preview ([#2023](https://github.com/andymai/gridfinity-layout-tool/issues/2023)) ([0bf922b](https://github.com/andymai/gridfinity-layout-tool/commit/0bf922b457781322581a65b10d9250c9da1bf5a1))

## [4.146.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.145.2...gridfinity-layout-tool-v4.146.0) (2026-06-05)

### Features

- **labs:** graduate faster live preview out of labs ([#2021](https://github.com/andymai/gridfinity-layout-tool/issues/2021)) ([2e0c764](https://github.com/andymai/gridfinity-layout-tool/commit/2e0c7640ea4022933b213964224ea38fb40e0b35))

## [4.145.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.145.1...gridfinity-layout-tool-v4.145.2) (2026-06-05)

### Bug Fixes

- **deps:** bump brepjs 18.66.1 -&gt; 18.66.2 (Manifold honeycomb wall-pattern fix) ([#2014](https://github.com/andymai/gridfinity-layout-tool/issues/2014)) ([40e1979](https://github.com/andymai/gridfinity-layout-tool/commit/40e197966f0e156b33cb976d91b1b0a22ba3ad4e))

## [4.145.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.145.0...gridfinity-layout-tool-v4.145.1) (2026-06-05)

### Bug Fixes

- **labs:** re-render feature toggles when flags change ([#2011](https://github.com/andymai/gridfinity-layout-tool/issues/2011)) ([80b2ab0](https://github.com/andymai/gridfinity-layout-tool/commit/80b2ab02fa5cc40b392351bf8f63ee10d95d9b3a))

## [4.145.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.144.2...gridfinity-layout-tool-v4.145.0) (2026-06-05)

### Features

- **generation:** faster live 3D preview via Manifold draft kernel ([#2009](https://github.com/andymai/gridfinity-layout-tool/issues/2009)) ([8cead49](https://github.com/andymai/gridfinity-layout-tool/commit/8cead492b7537f255520a5e60f99f96439307048))

## [4.144.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.144.1...gridfinity-layout-tool-v4.144.2) (2026-06-04)

### Bug Fixes

- **cutouts:** translate path vertices for array instances ([#2006](https://github.com/andymai/gridfinity-layout-tool/issues/2006)) ([95730c9](https://github.com/andymai/gridfinity-layout-tool/commit/95730c9e2e8521d061e6615b763323a4b2fbe826))

## [4.144.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.144.0...gridfinity-layout-tool-v4.144.1) (2026-06-04)

### Bug Fixes

- **generation:** stop path cutouts collapsing to a rectangle on duplicate vertices ([#2004](https://github.com/andymai/gridfinity-layout-tool/issues/2004)) ([a4fc6dd](https://github.com/andymai/gridfinity-layout-tool/commit/a4fc6ddc898c4a47b6c10353ef77951017bef456))

## [4.144.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.143.0...gridfinity-layout-tool-v4.144.0) (2026-06-04)

### Features

- **cutout-editor:** responsive multi-select toolbar + accessibility + tests ([#2002](https://github.com/andymai/gridfinity-layout-tool/issues/2002)) ([ef07a66](https://github.com/andymai/gridfinity-layout-tool/commit/ef07a6693fd27bbb1834f0e44be94defbb967c71))

## [4.143.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.142.0...gridfinity-layout-tool-v4.143.0) (2026-06-04)

### Features

- **cutout-editor:** inspector panel UX overhaul + array tile performance ([20890d6](https://github.com/andymai/gridfinity-layout-tool/commit/20890d6eaa913aa42840db4167df4e78a8043bb5))

## [4.142.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.141.0...gridfinity-layout-tool-v4.142.0) (2026-06-04)

### Features

- **slider:** tactile grip knob with app-matched polish ([#1999](https://github.com/andymai/gridfinity-layout-tool/issues/1999)) ([a6f6cdd](https://github.com/andymai/gridfinity-layout-tool/commit/a6f6cddee2ed7c21eca83ceed4e967c5fd0aca69))

## [4.141.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.140.0...gridfinity-layout-tool-v4.141.0) (2026-06-04)

### Features

- **cutout-editor:** polish side-panel controls + smart fit defaults ([#1997](https://github.com/andymai/gridfinity-layout-tool/issues/1997)) ([ed43124](https://github.com/andymai/gridfinity-layout-tool/commit/ed4312406bc4b56c68d45dc1c3a00eeed9e4c8b0))

## [4.140.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.139.0...gridfinity-layout-tool-v4.140.0) (2026-06-04)

### Features

- **cutouts:** cutout editor inspector overhaul (dock + number-first controls + states) ([#1995](https://github.com/andymai/gridfinity-layout-tool/issues/1995)) ([be5934c](https://github.com/andymai/gridfinity-layout-tool/commit/be5934c9b57a2df6a8565e673755982cd9ba255a))

## [4.139.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.138.0...gridfinity-layout-tool-v4.139.0) (2026-06-03)

### Features

- **pwa:** apply updates without interrupting active sessions ([#1990](https://github.com/andymai/gridfinity-layout-tool/issues/1990)) ([51b788d](https://github.com/andymai/gridfinity-layout-tool/commit/51b788d8235a4db423039e39fbc843c3dd67b849))

## [4.138.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.137.0...gridfinity-layout-tool-v4.138.0) (2026-06-03)

### Features

- **cutouts:** show engraved labels in the 2D cut editor ([#1988](https://github.com/andymai/gridfinity-layout-tool/issues/1988)) ([5d56658](https://github.com/andymai/gridfinity-layout-tool/commit/5d566582ae5d8faa21d5d11e4005f2d6b8df8d1b))

## [4.137.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.136.2...gridfinity-layout-tool-v4.137.0) (2026-06-03)

### Features

- custom cutout shapes, entry chamfers, and parametric arrays for organizers ([#1985](https://github.com/andymai/gridfinity-layout-tool/issues/1985)) ([c6517a5](https://github.com/andymai/gridfinity-layout-tool/commit/c6517a589f1533899015757b95c7ce4aeed907e2))

## [4.136.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.136.1...gridfinity-layout-tool-v4.136.2) (2026-06-03)

### Bug Fixes

- **generation:** include overhang expansion in innerW/innerD ([#1984](https://github.com/andymai/gridfinity-layout-tool/issues/1984)) ([d6f4e4a](https://github.com/andymai/gridfinity-layout-tool/commit/d6f4e4ad8e92d67c415cb5b4ce8bcc04e7e6b965))

## [4.136.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.136.0...gridfinity-layout-tool-v4.136.1) (2026-06-03)

### Bug Fixes

- **error-boundary:** remove one-click destructive reset from crash screens ([#1979](https://github.com/andymai/gridfinity-layout-tool/issues/1979)) ([185cb07](https://github.com/andymai/gridfinity-layout-tool/commit/185cb071d0a950e6aa1180a8533dcf5d19ba5636))

## [4.136.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.135.0...gridfinity-layout-tool-v4.136.0) (2026-06-02)

### Features

- **kernel:** make occt-wasm the default geometry kernel, remove legacy opencascade ([#1970](https://github.com/andymai/gridfinity-layout-tool/issues/1970)) ([5f5db50](https://github.com/andymai/gridfinity-layout-tool/commit/5f5db5094292c089142805dd72ed1f4d39d9a924))

### Bug Fixes

- **generation:** round cavity corners to fix corner gap on thin-walled dividers ([#1968](https://github.com/andymai/gridfinity-layout-tool/issues/1968)) ([#1969](https://github.com/andymai/gridfinity-layout-tool/issues/1969)) ([918eff5](https://github.com/andymai/gridfinity-layout-tool/commit/918eff5fe9c36c1d54d8b4648fdb7a318b961ada))

## [4.135.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.134.0...gridfinity-layout-tool-v4.135.0) (2026-06-02)

### Features

- **baseplate:** make padding alignment control self-explanatory ([#1966](https://github.com/andymai/gridfinity-layout-tool/issues/1966)) ([24bed71](https://github.com/andymai/gridfinity-layout-tool/commit/24bed712d6c2ee9555e4a3f2c9531df88860aeba))

## [4.134.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.133.0...gridfinity-layout-tool-v4.134.0) (2026-06-01)

### Features

- add a bin design showcase gallery ([#1964](https://github.com/andymai/gridfinity-layout-tool/issues/1964)) ([3f05b56](https://github.com/andymai/gridfinity-layout-tool/commit/3f05b561e003751b3cb08117c5a72d127006167c))

## [4.133.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.132.3...gridfinity-layout-tool-v4.133.0) (2026-06-01)

### Features

- rebrand the bin palette as "Size Brush" with clear paint-mode feedback ([#1962](https://github.com/andymai/gridfinity-layout-tool/issues/1962)) ([ec129ff](https://github.com/andymai/gridfinity-layout-tool/commit/ec129ff72e780f0cdb562d0b6f9a14617963ec67))

## [4.132.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.132.2...gridfinity-layout-tool-v4.132.3) (2026-05-31)

### Bug Fixes

- **bin-designer:** allow fractional magnet depth input ([#1958](https://github.com/andymai/gridfinity-layout-tool/issues/1958)) ([2aee382](https://github.com/andymai/gridfinity-layout-tool/commit/2aee382224e0d8cbf3c0d77a2188cd24ce50f5c6))

## [4.132.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.132.1...gridfinity-layout-tool-v4.132.2) (2026-05-31)

### Bug Fixes

- **print-export:** color the lid by extruder so BambuStudio renders it ([#1955](https://github.com/andymai/gridfinity-layout-tool/issues/1955)) ([860b645](https://github.com/andymai/gridfinity-layout-tool/commit/860b645b6feb1b4dc15c704f3ace221a6da18220))

## [4.132.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.132.0...gridfinity-layout-tool-v4.132.1) (2026-05-31)

### Bug Fixes

- **print-export:** preserve overhang when splitting an oversized bin ([#1952](https://github.com/andymai/gridfinity-layout-tool/issues/1952)) ([570a2ca](https://github.com/andymai/gridfinity-layout-tool/commit/570a2ca166f97de48a4baf16a3e2787af7ed6d8b))

## [4.132.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.131.0...gridfinity-layout-tool-v4.132.0) (2026-05-31)

### Features

- generated bin-grid identicon avatars (dock + collaborators) ([#1950](https://github.com/andymai/gridfinity-layout-tool/issues/1950)) ([4be33b8](https://github.com/andymai/gridfinity-layout-tool/commit/4be33b88763ad9bc750e8e611e1d47b8315f488e))

## [4.131.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.130.0...gridfinity-layout-tool-v4.131.0) (2026-05-31)

### Features

- **bin-designer:** highlight the affected wall when hovering overhang controls ([#1947](https://github.com/andymai/gridfinity-layout-tool/issues/1947)) ([2c9d6d8](https://github.com/andymai/gridfinity-layout-tool/commit/2c9d6d8a671f619a72d5223efa328566af66cae7))

## [4.130.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.129.1...gridfinity-layout-tool-v4.130.0) (2026-05-30)

### Features

- non-integral bins — overhang, over-tile baseplates, and fractional feet ([#1945](https://github.com/andymai/gridfinity-layout-tool/issues/1945)) ([cbc177e](https://github.com/andymai/gridfinity-layout-tool/commit/cbc177eaf9686ea477ca797e97b40f8c86221949))

## [4.129.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.129.0...gridfinity-layout-tool-v4.129.1) (2026-05-30)

### Bug Fixes

- **print-export:** make print-bed link toggle clearly visible ([#1943](https://github.com/andymai/gridfinity-layout-tool/issues/1943)) ([c780f99](https://github.com/andymai/gridfinity-layout-tool/commit/c780f993fcf071e64696f1220418fb196461a3c0)), closes [#1938](https://github.com/andymai/gridfinity-layout-tool/issues/1938)

## [4.129.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.128.0...gridfinity-layout-tool-v4.129.0) (2026-05-30)

### Features

- **layout-library:** header thumbnail quick-switch for layouts ([#1941](https://github.com/andymai/gridfinity-layout-tool/issues/1941)) ([6ec4ec2](https://github.com/andymai/gridfinity-layout-tool/commit/6ec4ec2e992356788050f5d16a1b5ef748a04849))

## [4.128.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.127.0...gridfinity-layout-tool-v4.128.0) (2026-05-30)

### Features

- **bin-designer:** organize saved designs with tags, filtering, and bulk actions ([#1939](https://github.com/andymai/gridfinity-layout-tool/issues/1939)) ([86feab6](https://github.com/andymai/gridfinity-layout-tool/commit/86feab627f30701a014c103716e7360205317e13))

## [4.127.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.126.1...gridfinity-layout-tool-v4.127.0) (2026-05-29)

### Features

- **bin-designer:** add synced organization tags to saved designs ([#1936](https://github.com/andymai/gridfinity-layout-tool/issues/1936)) ([7d732ba](https://github.com/andymai/gridfinity-layout-tool/commit/7d732bab7603101077f511de12fb0c23d8ba467a))

## [4.126.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.126.0...gridfinity-layout-tool-v4.126.1) (2026-05-29)

### Bug Fixes

- **bin-designer:** stop 3D preview crashing when the browser auto-translates ([#1934](https://github.com/andymai/gridfinity-layout-tool/issues/1934)) ([d5d4d6a](https://github.com/andymai/gridfinity-layout-tool/commit/d5d4d6a4ea066a1ba4f8db115094a63431ee7d95))

## [4.126.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.125.2...gridfinity-layout-tool-v4.126.0) (2026-05-29)

### Features

- **bin-designer:** angle-first diagonal divider editing ([#1932](https://github.com/andymai/gridfinity-layout-tool/issues/1932)) ([7b892b7](https://github.com/andymai/gridfinity-layout-tool/commit/7b892b78c96841d85a576f321e2dc4ed641ee1ab))

## [4.125.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.125.1...gridfinity-layout-tool-v4.125.2) (2026-05-29)

### Bug Fixes

- **generation:** retain occt-wasm kernel wrapper to prevent GC use-after-free ([#1930](https://github.com/andymai/gridfinity-layout-tool/issues/1930)) ([e56a8fa](https://github.com/andymai/gridfinity-layout-tool/commit/e56a8fa27de7ffdbd5bd427f0fdae7cd65687aac))

## [4.125.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.125.0...gridfinity-layout-tool-v4.125.1) (2026-05-29)

### Bug Fixes

- **bin-designer:** fit default 3D preview to screen at any bin size ([#1928](https://github.com/andymai/gridfinity-layout-tool/issues/1928)) ([b26601b](https://github.com/andymai/gridfinity-layout-tool/commit/b26601b4d221144da5a23d8cd02e160badd666dc))

## [4.125.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.124.0...gridfinity-layout-tool-v4.125.0) (2026-05-29)

### Features

- **baseplate:** dovetail-key connectors for split baseplates ([#1610](https://github.com/andymai/gridfinity-layout-tool/issues/1610)) ([#1921](https://github.com/andymai/gridfinity-layout-tool/issues/1921)) ([7c1c1d3](https://github.com/andymai/gridfinity-layout-tool/commit/7c1c1d3822835f58c45aabeda506d0fd8d5a215c))

## [4.124.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.8...gridfinity-layout-tool-v4.124.0) (2026-05-29)

### Features

- **split-bin:** wall connectors to keep tall split pieces aligned ([#1922](https://github.com/andymai/gridfinity-layout-tool/issues/1922)) ([f3102f1](https://github.com/andymai/gridfinity-layout-tool/commit/f3102f11af2f1880fbb413b1d1d579ecda0175af))

## [4.123.8](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.7...gridfinity-layout-tool-v4.123.8) (2026-05-29)

### Bug Fixes

- **baseplate:** restore top-down fit-in-view as the default camera ([#1923](https://github.com/andymai/gridfinity-layout-tool/issues/1923)) ([5ca6bd5](https://github.com/andymai/gridfinity-layout-tool/commit/5ca6bd506682fdc92e788a8f534a64b5ce358ad1))

## [4.123.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.6...gridfinity-layout-tool-v4.123.7) (2026-05-28)

### Bug Fixes

- **bin-designer:** wall cutouts now carry through dividers ([#1882](https://github.com/andymai/gridfinity-layout-tool/issues/1882)) ([#1919](https://github.com/andymai/gridfinity-layout-tool/issues/1919)) ([0b1e872](https://github.com/andymai/gridfinity-layout-tool/commit/0b1e872329a764bca2e55a5a5492fd805026156d))

## [4.123.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.5...gridfinity-layout-tool-v4.123.6) (2026-05-28)

### Bug Fixes

- **vite:** exclude occt-wasm from optimizeDeps pre-bundling ([#1917](https://github.com/andymai/gridfinity-layout-tool/issues/1917)) ([fb52ea7](https://github.com/andymai/gridfinity-layout-tool/commit/fb52ea7c6d54f5b5a853f1e9663061100d329beb))

## [4.123.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.4...gridfinity-layout-tool-v4.123.5) (2026-05-28)

### Bug Fixes

- **i18n:** translate hardcoded UI strings that bypassed t() lookups ([#1915](https://github.com/andymai/gridfinity-layout-tool/issues/1915)) ([c308a3f](https://github.com/andymai/gridfinity-layout-tool/commit/c308a3f5163d8436270dc4b1f2941432fa774861))

## [4.123.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.3...gridfinity-layout-tool-v4.123.4) (2026-05-28)

### Bug Fixes

- **estimates:** count label tabs by group, not by column ([#1913](https://github.com/andymai/gridfinity-layout-tool/issues/1913)) ([77b3b48](https://github.com/andymai/gridfinity-layout-tool/commit/77b3b4848f23a3721d98f017aaa8995b700eaae1))

## [4.123.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.2...gridfinity-layout-tool-v4.123.3) (2026-05-28)

### Bug Fixes

- **bin-designer:** show both print bed dimensions in Physical Units ([#1910](https://github.com/andymai/gridfinity-layout-tool/issues/1910)) ([7ce5670](https://github.com/andymai/gridfinity-layout-tool/commit/7ce567074837f059b24dd48f35a59a3d03408a15))

## [4.123.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.1...gridfinity-layout-tool-v4.123.2) (2026-05-28)

### Bug Fixes

- **export:** multi-color polish (lid color, lid layout, lip parity) ([#1903](https://github.com/andymai/gridfinity-layout-tool/issues/1903)) ([303d938](https://github.com/andymai/gridfinity-layout-tool/commit/303d938736cc712c9a16c4d619990915e26cae43))

## [4.123.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.123.0...gridfinity-layout-tool-v4.123.1) (2026-05-28)

### Bug Fixes

- **split-bin:** cut stacking lip with wall cutouts ([#1908](https://github.com/andymai/gridfinity-layout-tool/issues/1908)) ([5c041ff](https://github.com/andymai/gridfinity-layout-tool/commit/5c041ffd679d3f24619783c8dddd31630b2562d1))

## [4.123.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.122.0...gridfinity-layout-tool-v4.123.0) (2026-05-28)

### Features

- **label-tabs:** tuck-under ledges for wire bins ([#1904](https://github.com/andymai/gridfinity-layout-tool/issues/1904)) ([1b63337](https://github.com/andymai/gridfinity-layout-tool/commit/1b633374730623c052d30757cdcee3f71c6efab1))

## [4.122.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.121.0...gridfinity-layout-tool-v4.122.0) (2026-05-27)

### Features

- **label-tabs:** add adjustable shelf height ([#1901](https://github.com/andymai/gridfinity-layout-tool/issues/1901)) ([f03602f](https://github.com/andymai/gridfinity-layout-tool/commit/f03602f701f234970471b4c731918306c5e26e14))

## [4.121.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.120.7...gridfinity-layout-tool-v4.121.0) (2026-05-27)

### Features

- **i18n:** add Japanese (ja) locale ([#1899](https://github.com/andymai/gridfinity-layout-tool/issues/1899)) ([d4f70ab](https://github.com/andymai/gridfinity-layout-tool/commit/d4f70abc8653670bf70d5efa936cf3d094995991))

## [4.120.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.120.6...gridfinity-layout-tool-v4.120.7) (2026-05-27)

### Bug Fixes

- pin acceleration to silence Orca + sync server caps with [#1873](https://github.com/andymai/gridfinity-layout-tool/issues/1873) ([#1896](https://github.com/andymai/gridfinity-layout-tool/issues/1896)) ([a07c41d](https://github.com/andymai/gridfinity-layout-tool/commit/a07c41d612f4355eb6d751b315c9dd4e05db2da1))

## [4.120.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.120.5...gridfinity-layout-tool-v4.120.6) (2026-05-27)

### Bug Fixes

- **export:** center bins on the plate when claiming BambuStudio identity ([#1895](https://github.com/andymai/gridfinity-layout-tool/issues/1895)) ([5edde06](https://github.com/andymai/gridfinity-layout-tool/commit/5edde0656b5ba7bfc79e91c32728da3226e35644))
- **export:** pre-fill AMS palette for multi-color 3MFs in BambuStudio ([#1893](https://github.com/andymai/gridfinity-layout-tool/issues/1893)) ([b5dac2d](https://github.com/andymai/gridfinity-layout-tool/commit/b5dac2de1e4d9074dd421e291f677c16f4522c1e))

## [4.120.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.120.4...gridfinity-layout-tool-v4.120.5) (2026-05-27)

### Bug Fixes

- **export:** off-by-one collapsed body+lip onto the same AMS slot ([#1891](https://github.com/andymai/gridfinity-layout-tool/issues/1891)) ([785ab91](https://github.com/andymai/gridfinity-layout-tool/commit/785ab91c80b56cbb5ad8824d92ad47864b4bac67))

## [4.120.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.120.3...gridfinity-layout-tool-v4.120.4) (2026-05-27)

### Bug Fixes

- **export:** satisfy OrcaSlicer's multi-material slice validation ([#1889](https://github.com/andymai/gridfinity-layout-tool/issues/1889)) ([fd35a22](https://github.com/andymai/gridfinity-layout-tool/commit/fd35a22d04e418188103815df9dba7dd300b75ab))

## [4.120.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.120.2...gridfinity-layout-tool-v4.120.3) (2026-05-27)

### Bug Fixes

- **export:** drop BambuStudio identity claim — OrcaSlicer rejects it ([#1887](https://github.com/andymai/gridfinity-layout-tool/issues/1887)) ([692646c](https://github.com/andymai/gridfinity-layout-tool/commit/692646c02fef2920528f20a61255ab133f632c5c))

## [4.120.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.120.1...gridfinity-layout-tool-v4.120.2) (2026-05-27)

### Bug Fixes

- **export:** paint per-triangle via paint_color for Bambu/Orca/Prusa ([#1885](https://github.com/andymai/gridfinity-layout-tool/issues/1885)) ([1dc8f34](https://github.com/andymai/gridfinity-layout-tool/commit/1dc8f3438e4f1b293c17dd60a33a260632cd38cf))

## [4.120.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.120.0...gridfinity-layout-tool-v4.120.1) (2026-05-26)

### Bug Fixes

- **export:** emit 3MF Materials Extension colorgroup for Bambu/Orca + spec audit ([#1883](https://github.com/andymai/gridfinity-layout-tool/issues/1883)) ([d21dbab](https://github.com/andymai/gridfinity-layout-tool/commit/d21dbab7833415a5c202d44f342f0e40d8e69e0f))

## [4.120.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.119.1...gridfinity-layout-tool-v4.120.0) (2026-05-25)

### Features

- **bin-designer:** pathfinder boolean controls in the cutout editor ([#1878](https://github.com/andymai/gridfinity-layout-tool/issues/1878)) ([3a33c7e](https://github.com/andymai/gridfinity-layout-tool/commit/3a33c7e2f57b9ed157203a2c65a3c62a83bd3c1b))

## [4.119.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.119.0...gridfinity-layout-tool-v4.119.1) (2026-05-25)

### Performance

- **generation:** instrument + bench + safe wall-pattern optimizations ([#1879](https://github.com/andymai/gridfinity-layout-tool/issues/1879)) ([9051477](https://github.com/andymai/gridfinity-layout-tool/commit/905147733ec780dfcf2842c1f6cdfb0cd80f66c0))

## [4.119.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.118.1...gridfinity-layout-tool-v4.119.0) (2026-05-24)

### Features

- **bin-designer:** raise compartment row/col cap from 8 to 12 ([#1873](https://github.com/andymai/gridfinity-layout-tool/issues/1873)) ([5f9fe59](https://github.com/andymai/gridfinity-layout-tool/commit/5f9fe59db5023c70c0775d495ed4f0ac164f8221))

## [4.118.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.118.0...gridfinity-layout-tool-v4.118.1) (2026-05-24)

### Bug Fixes

- **preview:** set Z-up on drei cameras at construction time ([#1874](https://github.com/andymai/gridfinity-layout-tool/issues/1874)) ([99441ee](https://github.com/andymai/gridfinity-layout-tool/commit/99441eef33328b1e24f0803932297ea7629bdef9))

## [4.118.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.117.2...gridfinity-layout-tool-v4.118.0) (2026-05-24)

### Features

- **preview:** add xray and projection toggles ([#1870](https://github.com/andymai/gridfinity-layout-tool/issues/1870)) ([92eb99b](https://github.com/andymai/gridfinity-layout-tool/commit/92eb99b864c9dbde5b59d7ff7efbea033c579e81))

## [4.117.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.117.1...gridfinity-layout-tool-v4.117.2) (2026-05-24)

### Bug Fixes

- **generation:** route solid-bin cutouts through booleanStage's cutAllBisect ([#1866](https://github.com/andymai/gridfinity-layout-tool/issues/1866)) ([0199ed5](https://github.com/andymai/gridfinity-layout-tool/commit/0199ed5b48a925fd73d87ab293623113041951e5))

## [4.117.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.117.0...gridfinity-layout-tool-v4.117.1) (2026-05-24)

### Bug Fixes

- **generation:** surface cutout boolean failures instead of dropping them ([#1864](https://github.com/andymai/gridfinity-layout-tool/issues/1864)) ([e8cb300](https://github.com/andymai/gridfinity-layout-tool/commit/e8cb300ecaf131b64c4e635a024814e18c8b1c85))

## [4.117.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.116.2...gridfinity-layout-tool-v4.117.0) (2026-05-23)

### Features

- **baseplate:** add 9-point padding anchor selector ([#1862](https://github.com/andymai/gridfinity-layout-tool/issues/1862)) ([ef27601](https://github.com/andymai/gridfinity-layout-tool/commit/ef27601dac9401e1f73a49cbed59208672c8a0db))

## [4.116.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.116.1...gridfinity-layout-tool-v4.116.2) (2026-05-23)

### Bug Fixes

- **cloud-share:** unblock first-time recipients of share links ([#1860](https://github.com/andymai/gridfinity-layout-tool/issues/1860)) ([b9ea617](https://github.com/andymai/gridfinity-layout-tool/commit/b9ea6178d8e53fcec108a77d6d98de97f90cebe4))

## [4.116.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.116.0...gridfinity-layout-tool-v4.116.1) (2026-05-23)

### Bug Fixes

- **bin-designer:** include text zone in slicer handoff preview ([#1857](https://github.com/andymai/gridfinity-layout-tool/issues/1857)) ([c25ed79](https://github.com/andymai/gridfinity-layout-tool/commit/c25ed79a46ebe231c8da6b38917e72942e9d2045))

## [4.116.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.115.4...gridfinity-layout-tool-v4.116.0) (2026-05-22)

### Features

- **bin-designer:** redesign diagonal-divider UI ([#1855](https://github.com/andymai/gridfinity-layout-tool/issues/1855)) ([e6cbed4](https://github.com/andymai/gridfinity-layout-tool/commit/e6cbed4ee70780e99292ab27c1e7deaba9f4c18c))

## [4.115.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.115.3...gridfinity-layout-tool-v4.115.4) (2026-05-22)

### Bug Fixes

- **generation:** [#1822](https://github.com/andymai/gridfinity-layout-tool/issues/1822) — manifold coverage + booleanStage simplify ([#1853](https://github.com/andymai/gridfinity-layout-tool/issues/1853)) ([004b65f](https://github.com/andymai/gridfinity-layout-tool/commit/004b65f5d2f116ffc7a45ae34e1ef3423f06d6bb))

## [4.115.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.115.2...gridfinity-layout-tool-v4.115.3) (2026-05-22)

### Bug Fixes

- **generation:** [#1850](https://github.com/andymai/gridfinity-layout-tool/issues/1850) — drop scoop rim fillet that broke STL export ([#1851](https://github.com/andymai/gridfinity-layout-tool/issues/1851)) ([cd607b1](https://github.com/andymai/gridfinity-layout-tool/commit/cd607b1261d7e28562cda72c82ee70c90478d5c8))

## [4.115.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.115.1...gridfinity-layout-tool-v4.115.2) (2026-05-21)

### Bug Fixes

- **baseplate:** [#1847](https://github.com/andymai/gridfinity-layout-tool/issues/1847) — dovetail positions honor fractionalEdge under rotation ([#1848](https://github.com/andymai/gridfinity-layout-tool/issues/1848)) ([c0f91d3](https://github.com/andymai/gridfinity-layout-tool/commit/c0f91d369d70c0d10fdc329e1075786cb141f4e1))

## [4.115.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.115.0...gridfinity-layout-tool-v4.115.1) (2026-05-21)

### Bug Fixes

- **generation:** [#1822](https://github.com/andymai/gridfinity-layout-tool/issues/1822) — wire dividerOverrides through the cut path ([#1844](https://github.com/andymai/gridfinity-layout-tool/issues/1844)) ([7d2d2f2](https://github.com/andymai/gridfinity-layout-tool/commit/7d2d2f21fdec5f3aa792a48b82923001e5172671))

## [4.115.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.114.1...gridfinity-layout-tool-v4.115.0) (2026-05-21)

### Features

- **bin-designer:** angled-dividers polish + flag graduation (PR 4 of 4) ([#1840](https://github.com/andymai/gridfinity-layout-tool/issues/1840)) ([2fed8d2](https://github.com/andymai/gridfinity-layout-tool/commit/2fed8d2217d854d0055db28a42b79b09bb990b53))

### Bug Fixes

- **bin-designer:** [#1840](https://github.com/andymai/gridfinity-layout-tool/issues/1840) review — partial-span tilt coverage + 3 smaller ([#1842](https://github.com/andymai/gridfinity-layout-tool/issues/1842)) ([efd89ea](https://github.com/andymai/gridfinity-layout-tool/commit/efd89ea525477febc51187d27d3329c7b9c38984))

## [4.114.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.114.0...gridfinity-layout-tool-v4.114.1) (2026-05-21)

### Bug Fixes

- **bin-designer:** [#1835](https://github.com/andymai/gridfinity-layout-tool/issues/1835) canvas-drag review — 8 items, 2 critical ([#1837](https://github.com/andymai/gridfinity-layout-tool/issues/1837)) ([39b083d](https://github.com/andymai/gridfinity-layout-tool/commit/39b083d1c297528cbcc50f73ee368a498224308b))
- **bin-designer:** [#1837](https://github.com/andymai/gridfinity-layout-tool/issues/1837) review — critical commit regression + doc/sync nits ([#1839](https://github.com/andymai/gridfinity-layout-tool/issues/1839)) ([3378c2a](https://github.com/andymai/gridfinity-layout-tool/commit/3378c2a856c2a471f492fb6ed40e964a5ee52150))

## [4.114.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.113.0...gridfinity-layout-tool-v4.114.0) (2026-05-21)

### Features

- **bin-designer:** canvas drag handles for angled dividers (PR 3 of 3-ish) ([#1835](https://github.com/andymai/gridfinity-layout-tool/issues/1835)) ([1085a58](https://github.com/andymai/gridfinity-layout-tool/commit/1085a588cfb9c2b72f0c9f5e9f9193110aeeb9d5))

## [4.113.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.112.1...gridfinity-layout-tool-v4.113.0) (2026-05-21)

### Features

- **bin-designer:** angled-dividers panel UI (PR 2 of 3) ([#1832](https://github.com/andymai/gridfinity-layout-tool/issues/1832)) ([040cde5](https://github.com/andymai/gridfinity-layout-tool/commit/040cde5650b9f6c3a6aa267150aa454676acff86))

### Bug Fixes

- **bin-designer:** [#1832](https://github.com/andymai/gridfinity-layout-tool/issues/1832) review carryover (critical first-time UX + 2 smaller) ([#1834](https://github.com/andymai/gridfinity-layout-tool/issues/1834)) ([7adee20](https://github.com/andymai/gridfinity-layout-tool/commit/7adee20bcb6d430e5f87dc85b8a2712c5a029742))

## [4.112.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.112.0...gridfinity-layout-tool-v4.112.1) (2026-05-21)

### Bug Fixes

- **bin-designer:** address [#1829](https://github.com/andymai/gridfinity-layout-tool/issues/1829) follow-up review (3 items) ([#1831](https://github.com/andymai/gridfinity-layout-tool/issues/1831)) ([450bd0c](https://github.com/andymai/gridfinity-layout-tool/commit/450bd0c92c96dabb302fc418227f807ed3a2c9a6))
- **bin-designer:** address Greptile + Copilot review on [#1827](https://github.com/andymai/gridfinity-layout-tool/issues/1827) ([#1829](https://github.com/andymai/gridfinity-layout-tool/issues/1829)) ([d307d3c](https://github.com/andymai/gridfinity-layout-tool/commit/d307d3cac21920053a6e2b98cb78a9621cd74075))

## [4.112.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.111.2...gridfinity-layout-tool-v4.112.0) (2026-05-21)

### Features

- **bin-designer:** foundation for angled dividers (issue [#1822](https://github.com/andymai/gridfinity-layout-tool/issues/1822)) ([#1827](https://github.com/andymai/gridfinity-layout-tool/issues/1827)) ([2fcc48c](https://github.com/andymai/gridfinity-layout-tool/commit/2fcc48cde232403bb2c455a4c85b4e6f1df3ccf2))

## [4.111.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.111.1...gridfinity-layout-tool-v4.111.2) (2026-05-21)

### Bug Fixes

- **bin-designer:** address [#1815](https://github.com/andymai/gridfinity-layout-tool/issues/1815) review (emboss coplanar fix + rotation-aware AABB) ([#1819](https://github.com/andymai/gridfinity-layout-tool/issues/1819)) ([d2a8312](https://github.com/andymai/gridfinity-layout-tool/commit/d2a83120f938989f1df2430fe90ecb561fe0bbef))

## [4.111.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.111.0...gridfinity-layout-tool-v4.111.1) (2026-05-21)

### Bug Fixes

- **bin-designer:** address [#1812](https://github.com/andymai/gridfinity-layout-tool/issues/1812) review carryover (a11y + typo + test polish) ([#1817](https://github.com/andymai/gridfinity-layout-tool/issues/1817)) ([a083ccc](https://github.com/andymai/gridfinity-layout-tool/commit/a083ccc491d137380752174dcb3cf979b3df996c))

## [4.111.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.110.1...gridfinity-layout-tool-v4.111.0) (2026-05-21)

### Features

- **bin-designer:** complete engraved-text feature (cutouts + emboss/through-cut + font picker) ([#1815](https://github.com/andymai/gridfinity-layout-tool/issues/1815)) ([bb4dc57](https://github.com/andymai/gridfinity-layout-tool/commit/bb4dc57e6b694bbbfa282c249c57e0aa3bfe38b5))

## [4.110.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.110.0...gridfinity-layout-tool-v4.110.1) (2026-05-21)

### Bug Fixes

- **bin-designer:** address [#1809](https://github.com/andymai/gridfinity-layout-tool/issues/1809) review (a11y + occt-wasm fonts + tests) ([#1812](https://github.com/andymai/gridfinity-layout-tool/issues/1812)) ([000ae64](https://github.com/andymai/gridfinity-layout-tool/commit/000ae648db1bcb02245c68f54049d0847a88678e))
- **bin-designer:** ghost previews track params.gridUnitMm ([#1814](https://github.com/andymai/gridfinity-layout-tool/issues/1814)) ([e00e7cd](https://github.com/andymai/gridfinity-layout-tool/commit/e00e7cdc6eefd6149599f19b64e086f39629ec41))

## [4.110.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.109.0...gridfinity-layout-tool-v4.110.0) (2026-05-21)

### Features

- **bin-designer:** engraved text on label tabs (end-to-end) ([#1809](https://github.com/andymai/gridfinity-layout-tool/issues/1809)) ([8ddb9d5](https://github.com/andymai/gridfinity-layout-tool/commit/8ddb9d514671db0b6303035bbca785c241a77265))

## [4.109.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.108.5...gridfinity-layout-tool-v4.109.0) (2026-05-21)

### Features

- **bin-designer:** foundation for engraved text on label tabs and cutouts ([#1807](https://github.com/andymai/gridfinity-layout-tool/issues/1807)) ([b55581e](https://github.com/andymai/gridfinity-layout-tool/commit/b55581e2ff9b3f751ea0731d1044f52a09797e76))

## [4.108.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.108.4...gridfinity-layout-tool-v4.108.5) (2026-05-20)

### Bug Fixes

- **bin-designer:** rotation-aware drag clamp + resize joint constraint ([#1805](https://github.com/andymai/gridfinity-layout-tool/issues/1805)) ([c86a06e](https://github.com/andymai/gridfinity-layout-tool/commit/c86a06e91314849d1de6372d46a587bfe3ae6c2c))

## [4.108.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.108.3...gridfinity-layout-tool-v4.108.4) (2026-05-20)

### Bug Fixes

- **bin-designer:** scale path cutouts on width/depth update ([#1803](https://github.com/andymai/gridfinity-layout-tool/issues/1803)) ([e1a6fe2](https://github.com/andymai/gridfinity-layout-tool/commit/e1a6fe2f612ab371be192ac46b8284cb2298988b))

## [4.108.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.108.2...gridfinity-layout-tool-v4.108.3) (2026-05-20)

### Bug Fixes

- **bin-designer:** skip generation epoch on cosmetic cutout mutations ([#1801](https://github.com/andymai/gridfinity-layout-tool/issues/1801)) ([8416577](https://github.com/andymai/gridfinity-layout-tool/commit/84165774baef56bdc25f30fe1dfe6b46ecbedffe))

## [4.108.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.108.1...gridfinity-layout-tool-v4.108.2) (2026-05-20)

### Bug Fixes

- **bin-designer:** tearing-safe useCustomBins + idle-aware autosave wait ([#1799](https://github.com/andymai/gridfinity-layout-tool/issues/1799)) ([409d255](https://github.com/andymai/gridfinity-layout-tool/commit/409d255d9c8bfce1d0e6025b4c539da82b3f5e9d))

## [4.108.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.108.0...gridfinity-layout-tool-v4.108.1) (2026-05-20)

### Bug Fixes

- **bin-designer:** handle diagonally-adjacent holes in custom shapes ([#1797](https://github.com/andymai/gridfinity-layout-tool/issues/1797)) ([8a220dc](https://github.com/andymai/gridfinity-layout-tool/commit/8a220dc3a14f44a76facf7dcda1e815b4d73fc83))

## [4.108.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.107.0...gridfinity-layout-tool-v4.108.0) (2026-05-20)

### Features

- **generation:** adopt brepjs cutAllBisect/fuseAllBisect (step 3 of [#1792](https://github.com/andymai/gridfinity-layout-tool/issues/1792)) ([#1795](https://github.com/andymai/gridfinity-layout-tool/issues/1795)) ([3685d02](https://github.com/andymai/gridfinity-layout-tool/commit/3685d027094f8b338dce6bf96f56d43d7e2f18c5))

## [4.107.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.106.0...gridfinity-layout-tool-v4.107.0) (2026-05-20)

### Features

- **analytics:** instrument boolean batch fallbacks (step 1 of [#1792](https://github.com/andymai/gridfinity-layout-tool/issues/1792)) ([#1793](https://github.com/andymai/gridfinity-layout-tool/issues/1793)) ([e56ebe7](https://github.com/andymai/gridfinity-layout-tool/commit/e56ebe76d70d384cf39c660a6db2dfd22c58a64b))

## [4.106.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.105.2...gridfinity-layout-tool-v4.106.0) (2026-05-20)

### Features

- **analytics:** emit per-cache hit rates in generation_cache_stats ([#1790](https://github.com/andymai/gridfinity-layout-tool/issues/1790)) ([2e40752](https://github.com/andymai/gridfinity-layout-tool/commit/2e40752d2018b76c4bf0fb07887bef3f6ba53156))

## [4.105.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.105.1...gridfinity-layout-tool-v4.105.2) (2026-05-20)

### Bug Fixes

- **settings:** tighten physical unit bounds and add reset ([#1787](https://github.com/andymai/gridfinity-layout-tool/issues/1787)) ([0c2631f](https://github.com/andymai/gridfinity-layout-tool/commit/0c2631f5ae4180fb1cf1869f760b36bd3cce368b))

## [4.105.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.105.0...gridfinity-layout-tool-v4.105.1) (2026-05-20)

### Bug Fixes

- **layout-library:** always show card actions in grid view ([#1784](https://github.com/andymai/gridfinity-layout-tool/issues/1784)) ([5e88e2c](https://github.com/andymai/gridfinity-layout-tool/commit/5e88e2c122a9b9b50ad851ef7ade4c9b6d31fde3))

## [4.105.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.104.0...gridfinity-layout-tool-v4.105.0) (2026-05-19)

### Features

- **bin-designer:** background thumbnail regeneration on app boot ([#1770](https://github.com/andymai/gridfinity-layout-tool/issues/1770)) ([c097bb7](https://github.com/andymai/gridfinity-layout-tool/commit/c097bb7f2fd7d09560407b6a0d6c92a11b5e6cab))

### Bug Fixes

- **bin-designer:** set index buffer on offscreen thumbnail geometry ([#1769](https://github.com/andymai/gridfinity-layout-tool/issues/1769)) ([6ef0348](https://github.com/andymai/gridfinity-layout-tool/commit/6ef0348a5ba7b0ef11a6ccb9d8bdc4ad029100a9))

## [4.104.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.103.0...gridfinity-layout-tool-v4.104.0) (2026-05-19)

### Features

- **lid:** granular per-side rail conflicts + Fix UX ([#1767](https://github.com/andymai/gridfinity-layout-tool/issues/1767)) ([c84a269](https://github.com/andymai/gridfinity-layout-tool/commit/c84a2698c4ea9c5566f607f537f6dde6e3fae4c5))

## [4.103.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.102.0...gridfinity-layout-tool-v4.103.0) (2026-05-19)

### Features

- **seo:** planner-led title + internal linking + structured-data polish ([#1764](https://github.com/andymai/gridfinity-layout-tool/issues/1764)) ([a24ab78](https://github.com/andymai/gridfinity-layout-tool/commit/a24ab78df2a148270f4a45ba3450a5fefb813d5c))

### Bug Fixes

- **generation:** bypass OCCT STL writer for split-bin pieces ([#1760](https://github.com/andymai/gridfinity-layout-tool/issues/1760)) ([#1765](https://github.com/andymai/gridfinity-layout-tool/issues/1765)) ([411ba58](https://github.com/andymai/gridfinity-layout-tool/commit/411ba587db8f684db807ec94ac4701ef18bf5aba))

## [4.102.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.101.5...gridfinity-layout-tool-v4.102.0) (2026-05-19)

### Features

- **half-grid:** rename half-bin → half-grid, couple to halfSockets ([#1752](https://github.com/andymai/gridfinity-layout-tool/issues/1752)) ([#1762](https://github.com/andymai/gridfinity-layout-tool/issues/1762)) ([1cf920f](https://github.com/andymai/gridfinity-layout-tool/commit/1cf920fd7d0531064c186940d010b09f62167490))

## [4.101.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.101.4...gridfinity-layout-tool-v4.101.5) (2026-05-19)

### Bug Fixes

- **export:** translate brepjs export Err to a user-readable message ([#1757](https://github.com/andymai/gridfinity-layout-tool/issues/1757)) ([#1759](https://github.com/andymai/gridfinity-layout-tool/issues/1759)) ([a179a14](https://github.com/andymai/gridfinity-layout-tool/commit/a179a14349604ce61399cc10df75423f315d90bf))

## [4.101.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.101.3...gridfinity-layout-tool-v4.101.4) (2026-05-19)

### Bug Fixes

- **generation:** build compartmented bins as multi-cavity cut ([#1753](https://github.com/andymai/gridfinity-layout-tool/issues/1753)) ([#1756](https://github.com/andymai/gridfinity-layout-tool/issues/1756)) ([19497f8](https://github.com/andymai/gridfinity-layout-tool/commit/19497f8545da5b8b3691742cefeb1bec1c37e115))

## [4.101.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.101.2...gridfinity-layout-tool-v4.101.3) (2026-05-18)

### Bug Fixes

- **help:** surface print-bed help in designer and baseplate modes ([#1750](https://github.com/andymai/gridfinity-layout-tool/issues/1750)) ([1feb2ad](https://github.com/andymai/gridfinity-layout-tool/commit/1feb2ad72fb80a587ef0931714e3478c9e78001c))

## [4.101.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.101.1...gridfinity-layout-tool-v4.101.2) (2026-05-18)

### Bug Fixes

- **smoke:** raise /version.json timeout to 30s ([#1748](https://github.com/andymai/gridfinity-layout-tool/issues/1748)) ([45efda8](https://github.com/andymai/gridfinity-layout-tool/commit/45efda8f62b075ef0f5c4d1975d63d52e9e5d957))

## [4.101.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.101.0...gridfinity-layout-tool-v4.101.1) (2026-05-18)

### Bug Fixes

- **test:** route dispatcher test to jsdom env ([#1746](https://github.com/andymai/gridfinity-layout-tool/issues/1746)) ([6184bf0](https://github.com/andymai/gridfinity-layout-tool/commit/6184bf084b7620519f25a037fd9caa8bcd4138b2))

## [4.101.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.100.0...gridfinity-layout-tool-v4.101.0) (2026-05-18)

### Features

- **help:** mode-aware search + bin-designer catalog ([#1744](https://github.com/andymai/gridfinity-layout-tool/issues/1744)) ([62f3ad2](https://github.com/andymai/gridfinity-layout-tool/commit/62f3ad2afb805c1efc65af70aafab75ce4d50db9))

## [4.100.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.99.0...gridfinity-layout-tool-v4.100.0) (2026-05-18)

### Features

- **help:** ⌘K initialQuery + empty-state CTA + telemetry ([#1742](https://github.com/andymai/gridfinity-layout-tool/issues/1742)) ([2fff8f1](https://github.com/andymai/gridfinity-layout-tool/commit/2fff8f1108ef9f7ba50559dc643479342e470367))

## [4.99.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.98.0...gridfinity-layout-tool-v4.99.0) (2026-05-18)

### Features

- **help:** add unified search to MobileHelpModal ([#1740](https://github.com/andymai/gridfinity-layout-tool/issues/1740)) ([f3abb16](https://github.com/andymai/gridfinity-layout-tool/commit/f3abb1611047b57d5a1b7a6e3f10a5a0b232d363))
- **help:** expand catalog with 5 sidebar entries ([#1739](https://github.com/andymai/gridfinity-layout-tool/issues/1739)) ([225bf02](https://github.com/andymai/gridfinity-layout-tool/commit/225bf02ae3c57218df7de3460e26c99a579ad7fb))

## [4.98.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.97.0...gridfinity-layout-tool-v4.98.0) (2026-05-18)

### Features

- **help:** natural-language search across shortcuts + features + settings ([#1737](https://github.com/andymai/gridfinity-layout-tool/issues/1737)) ([d88b7eb](https://github.com/andymai/gridfinity-layout-tool/commit/d88b7eb87bf9c227683f2e484b1e9fb29fafc65b))

## [4.97.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.96.0...gridfinity-layout-tool-v4.97.0) (2026-05-18)

### Features

- **seo:** migrate /gridfinity-generator to markdown + localize for 8 locales ([#1735](https://github.com/andymai/gridfinity-layout-tool/issues/1735)) ([a596043](https://github.com/andymai/gridfinity-layout-tool/commit/a596043387ee7f310c90261ed07950ab048257d4))

## [4.96.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.95.1...gridfinity-layout-tool-v4.96.0) (2026-05-18)

### Features

- **seo:** add language switcher to nav on every content page ([#1733](https://github.com/andymai/gridfinity-layout-tool/issues/1733)) ([a150395](https://github.com/andymai/gridfinity-layout-tool/commit/a150395e5ca52017370e70d56fab52ddc47bdfd1))

## [4.95.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.95.0...gridfinity-layout-tool-v4.95.1) (2026-05-18)

### Bug Fixes

- **seo:** broken locale-root links (logo, CTA, breadcrumb home, body CTAs) ([#1731](https://github.com/andymai/gridfinity-layout-tool/issues/1731)) ([7981a77](https://github.com/andymai/gridfinity-layout-tool/commit/7981a77819e47e680fc2c2b0106615e3b1549a7f))

## [4.95.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.94.0...gridfinity-layout-tool-v4.95.0) (2026-05-18)

### Features

- **seo:** add phase-2 locales (nl, sv, nb, uk) for all content pages ([#1728](https://github.com/andymai/gridfinity-layout-tool/issues/1728)) ([c07887d](https://github.com/andymai/gridfinity-layout-tool/commit/c07887def376eceb0abed7f2ad4b95dcc57c9189))

## [4.94.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.93.0...gridfinity-layout-tool-v4.94.0) (2026-05-18)

### Features

- **seo:** localize generator pages for de/fr/es/pt-BR ([#1725](https://github.com/andymai/gridfinity-layout-tool/issues/1725)) ([43684bb](https://github.com/andymai/gridfinity-layout-tool/commit/43684bb3b61ecf23c910b9273aaa0c53a5b2c8f4))

## [4.93.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.92.0...gridfinity-layout-tool-v4.93.0) (2026-05-18)

### Features

- **seo:** emit googlebot/bingbot meta on all generated content pages ([#1723](https://github.com/andymai/gridfinity-layout-tool/issues/1723)) ([f9ec62e](https://github.com/andymai/gridfinity-layout-tool/commit/f9ec62ecd05ae991c4b70fce44b5b69ad4dc8a22))

### Bug Fixes

- **seo:** address Copilot review on build-content.ts ([#1720](https://github.com/andymai/gridfinity-layout-tool/issues/1720)) ([aa41316](https://github.com/andymai/gridfinity-layout-tool/commit/aa41316e41066abeb130bbdde74e1ca19ca1248a))

## [4.92.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.91.0...gridfinity-layout-tool-v4.92.0) (2026-05-18)

### Features

- **seo:** migrate hand-crafted pages to markdown-driven pipeline ([#1717](https://github.com/andymai/gridfinity-layout-tool/issues/1717)) ([8ce9fdf](https://github.com/andymai/gridfinity-layout-tool/commit/8ce9fdffa23c7b1aeb948416044413dc3aacb21c))

## [4.91.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.90.0...gridfinity-layout-tool-v4.91.0) (2026-05-18)

### Features

- **seo:** add de/fr/es/pt-BR locales for /what-is-gridfinity and /guide ([#1714](https://github.com/andymai/gridfinity-layout-tool/issues/1714)) ([b2e2c66](https://github.com/andymai/gridfinity-layout-tool/commit/b2e2c66c6769ec574c30d7a1a70787367597eef2))

## [4.90.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.89.0...gridfinity-layout-tool-v4.90.0) (2026-05-18)

### Features

- **seo:** add FAQPage and BreadcrumbList schema to /guide and /what-is-gridfinity ([#1711](https://github.com/andymai/gridfinity-layout-tool/issues/1711)) ([d846fe1](https://github.com/andymai/gridfinity-layout-tool/commit/d846fe13dba2eaecb1c023ee5e4d23b81ee38bf3))

## [4.89.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.88.4...gridfinity-layout-tool-v4.89.0) (2026-05-17)

### Features

- sync-admin CLI for blob/index integrity audits ([#1708](https://github.com/andymai/gridfinity-layout-tool/issues/1708)) ([c9d39ed](https://github.com/andymai/gridfinity-layout-tool/commit/c9d39eddb41aaea7a4c35e74de758d9a9d28f190))

## [4.88.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.88.3...gridfinity-layout-tool-v4.88.4) (2026-05-17)

### Bug Fixes

- **analytics:** filter browser-extension noise from PostHog capture ([#1706](https://github.com/andymai/gridfinity-layout-tool/issues/1706)) ([692eff6](https://github.com/andymai/gridfinity-layout-tool/commit/692eff6a53e2ba81fe267b5129fa502f927cfe66))

## [4.88.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.88.2...gridfinity-layout-tool-v4.88.3) (2026-05-17)

### Bug Fixes

- **lazy:** wrap design-linking dynamic imports with lazyWithRetry ([#1703](https://github.com/andymai/gridfinity-layout-tool/issues/1703)) ([6a46ffb](https://github.com/andymai/gridfinity-layout-tool/commit/6a46ffba8f0bdfb0bce5430f41e0dfd310e21d0a))

## [4.88.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.88.1...gridfinity-layout-tool-v4.88.2) (2026-05-16)

### Bug Fixes

- **sync:** gate manifest pull + outbox flush on authenticated session ([#1701](https://github.com/andymai/gridfinity-layout-tool/issues/1701)) ([9dabcfc](https://github.com/andymai/gridfinity-layout-tool/commit/9dabcfc0b052303e1faa9b5b52028d53b626c91e))

## [4.88.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.88.0...gridfinity-layout-tool-v4.88.1) (2026-05-16)

### Bug Fixes

- **baseplate:** show proactive fallback when WebGL is unavailable ([#1697](https://github.com/andymai/gridfinity-layout-tool/issues/1697)) ([b9ead4e](https://github.com/andymai/gridfinity-layout-tool/commit/b9ead4e638e09674fe00c3856ebcd3286340f3ee))

## [4.88.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.87.3...gridfinity-layout-tool-v4.88.0) (2026-05-16)

### Features

- **labs:** graduate cloud_sync — sign in to sync across devices ([#1693](https://github.com/andymai/gridfinity-layout-tool/issues/1693)) ([f2b48aa](https://github.com/andymai/gridfinity-layout-tool/commit/f2b48aa984477eb5b2978ba9d478dc1586f5c703))

## [4.87.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.87.2...gridfinity-layout-tool-v4.87.3) (2026-05-16)

### Bug Fixes

- **sync:** graduation prep — 10 verified defects ([#1691](https://github.com/andymai/gridfinity-layout-tool/issues/1691)) ([80356ac](https://github.com/andymai/gridfinity-layout-tool/commit/80356ac0e218076b32c6569635583738d7c8bbc8))

## [4.87.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.87.1...gridfinity-layout-tool-v4.87.2) (2026-05-16)

### Bug Fixes

- **sync:** carry design name in cloud payload ([#1689](https://github.com/andymai/gridfinity-layout-tool/issues/1689)) ([638afea](https://github.com/andymai/gridfinity-layout-tool/commit/638afea764969e9ab867a1b7d8b7beaabb7f232f))

## [4.87.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.87.0...gridfinity-layout-tool-v4.87.1) (2026-05-16)

### Bug Fixes

- **bin-designer:** keep material attach intact across multi-color toggle ([#1687](https://github.com/andymai/gridfinity-layout-tool/issues/1687)) ([6c0ecc4](https://github.com/andymai/gridfinity-layout-tool/commit/6c0ecc4c569ae70359f0da9ef1d523895b503e4c))

## [4.87.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.86.3...gridfinity-layout-tool-v4.87.0) (2026-05-16)

### Features

- **bin-designer:** eyedropper + swap tools for multi-color zones ([#1678](https://github.com/andymai/gridfinity-layout-tool/issues/1678)) ([9d22832](https://github.com/andymai/gridfinity-layout-tool/commit/9d22832d0b1cd757244bc034c7d5e2f76f83b2e9))

## [4.86.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.86.2...gridfinity-layout-tool-v4.86.3) (2026-05-16)

### Bug Fixes

- **api,security:** accept solid/flat/fillet enums and drop browsing-topics from Permissions-Policy ([2ccc270](https://github.com/andymai/gridfinity-layout-tool/commit/2ccc270c3ae41e507003bde344f0c5ddc39ae4c9))
- **api,security:** close validator enum gap, tighten CodeQL regex, relax browsing-topics ([#1684](https://github.com/andymai/gridfinity-layout-tool/issues/1684)) ([c52d397](https://github.com/andymai/gridfinity-layout-tool/commit/c52d3971865c28cb5662549b207e2f5b40c73013))
- **scripts:** broaden inline-script closing-tag regex for CodeQL js/bad-tag-filter ([481d7f7](https://github.com/andymai/gridfinity-layout-tool/commit/481d7f76845d8bb63829fcd05bc8d52c3b606fca))

## [4.86.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.86.1...gridfinity-layout-tool-v4.86.2) (2026-05-16)

### Bug Fixes

- **generation:** nudge split cut planes off socket-cell boundaries ([#1681](https://github.com/andymai/gridfinity-layout-tool/issues/1681)) ([bc2a9c1](https://github.com/andymai/gridfinity-layout-tool/commit/bc2a9c1e59b63c2a0d87d399daff88384724fce1))

## [4.86.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.86.0...gridfinity-layout-tool-v4.86.1) (2026-05-16)

### Bug Fixes

- **bin-designer:** roll back per-corner lip UI to a single lip color ([c45f8a8](https://github.com/andymai/gridfinity-layout-tool/commit/c45f8a8f90988f96036b40929932002efdc3d17b))
- **bin-designer:** roll back per-corner lip UI to a single lip color ([#1679](https://github.com/andymai/gridfinity-layout-tool/issues/1679)) ([7254c19](https://github.com/andymai/gridfinity-layout-tool/commit/7254c19e770e4e757f3e7da9447d6c760bc68220))
- **sync,csp:** unblock design sync + tighten CSP for fonts and inline scripts ([#1677](https://github.com/andymai/gridfinity-layout-tool/issues/1677)) ([c35764b](https://github.com/andymai/gridfinity-layout-tool/commit/c35764bec1e17a742816213ec4a1eeee2218a388))

## [4.86.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.85.0...gridfinity-layout-tool-v4.86.0) (2026-05-16)

### Features

- **bin-designer:** graduate multi-color export with per-design toggle ([#1674](https://github.com/andymai/gridfinity-layout-tool/issues/1674)) ([0fa4408](https://github.com/andymai/gridfinity-layout-tool/commit/0fa440891ad6c2ae27ae543e5ab13ebbc325a3d8))

## [4.85.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.84.0...gridfinity-layout-tool-v4.85.0) (2026-05-16)

### Features

- **bin-designer:** comprehensive color-panel UX/UI polish ([#1672](https://github.com/andymai/gridfinity-layout-tool/issues/1672)) ([fd991a5](https://github.com/andymai/gridfinity-layout-tool/commit/fd991a58dec48b8b74695426adaefe29a1f0450a))

## [4.84.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.83.0...gridfinity-layout-tool-v4.84.0) (2026-05-16)

### Features

- **bin-designer:** per-corner lip + base/scoop/dividers color zones ([#1671](https://github.com/andymai/gridfinity-layout-tool/issues/1671)) ([f2ff675](https://github.com/andymai/gridfinity-layout-tool/commit/f2ff675852f18f022c9a28c76d11ed00d741f252))
- **bin-designer:** redesign multi-color panel + fix popover anchor ([#1669](https://github.com/andymai/gridfinity-layout-tool/issues/1669)) ([8de3bab](https://github.com/andymai/gridfinity-layout-tool/commit/8de3bab857bc116d620d809447600eef7ccd0372))

## [4.83.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.82.2...gridfinity-layout-tool-v4.83.0) (2026-05-16)

### Features

- **baseplate:** snap-clip connector style alongside dovetails ([#1611](https://github.com/andymai/gridfinity-layout-tool/issues/1611)) ([9e2127f](https://github.com/andymai/gridfinity-layout-tool/commit/9e2127f40198199531e91608bb5b1333e954ae8b))

## [4.82.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.82.1...gridfinity-layout-tool-v4.82.2) (2026-05-16)

### Bug Fixes

- **sync:** accept the generateDesignId shape on the designer sync route ([#1664](https://github.com/andymai/gridfinity-layout-tool/issues/1664)) ([6c8d5bf](https://github.com/andymai/gridfinity-layout-tool/commit/6c8d5bf0e29f2e607c0f942624239504d2addbb7))

## [4.82.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.82.0...gridfinity-layout-tool-v4.82.1) (2026-05-15)

### Bug Fixes

- **generation:** propagate face tags via setShapeOrigin so multi-color export works ([#1662](https://github.com/andymai/gridfinity-layout-tool/issues/1662)) ([476b1e2](https://github.com/andymai/gridfinity-layout-tool/commit/476b1e29db1250a4a60cee4c67fcdfa36d419af8))

## [4.82.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.81.2...gridfinity-layout-tool-v4.82.0) (2026-05-15)

### Features

- **cutouts:** split scoop into per-axis radii with per-edge toggles ([#1660](https://github.com/andymai/gridfinity-layout-tool/issues/1660)) ([1a00899](https://github.com/andymai/gridfinity-layout-tool/commit/1a00899427ac7d4a9bc8aad667b4b81e3db2b57b))

## [4.81.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.81.1...gridfinity-layout-tool-v4.81.2) (2026-05-15)

### Bug Fixes

- **generation:** cut lid magnet holes before fusing stack grid ([#1657](https://github.com/andymai/gridfinity-layout-tool/issues/1657)) ([68f3a1a](https://github.com/andymai/gridfinity-layout-tool/commit/68f3a1a4fca9d934ebd6c24a1290c45b585f57c8))

## [4.81.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.81.0...gridfinity-layout-tool-v4.81.1) (2026-05-15)

### Bug Fixes

- **generation:** cut divider notches through lip in split slotted bins ([#1653](https://github.com/andymai/gridfinity-layout-tool/issues/1653)) ([6051fc0](https://github.com/andymai/gridfinity-layout-tool/commit/6051fc04aa20757e83e283e3cdcc3e83fed5fe8e))

## [4.81.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.80.0...gridfinity-layout-tool-v4.81.0) (2026-05-13)

### Features

- **baseplate:** rotational-symmetric split pieces ([#1648](https://github.com/andymai/gridfinity-layout-tool/issues/1648)) ([bdd00c0](https://github.com/andymai/gridfinity-layout-tool/commit/bdd00c0677527d0c4263b5a8112a322a85720aab))

## [4.80.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.79.1...gridfinity-layout-tool-v4.80.0) (2026-05-13)

### Features

- **baseplate:** auto-stack copies of each part in 3MF export ([#1646](https://github.com/andymai/gridfinity-layout-tool/issues/1646)) ([26e9c9b](https://github.com/andymai/gridfinity-layout-tool/commit/26e9c9b154e91360d10d1ad43975afa85e4f7750))

## [4.79.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.79.0...gridfinity-layout-tool-v4.79.1) (2026-05-13)

### Bug Fixes

- **bin-designer:** scale SVG imports to physical units and curve-aware bounds ([#1644](https://github.com/andymai/gridfinity-layout-tool/issues/1644)) ([34a0c7b](https://github.com/andymai/gridfinity-layout-tool/commit/34a0c7bac707795491d17ea6d0af79a601a508b1))

## [4.79.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.78.1...gridfinity-layout-tool-v4.79.0) (2026-05-11)

### Features

- **cutout-editor:** rewrite quickstart overlay with action-driving copy ([#1631](https://github.com/andymai/gridfinity-layout-tool/issues/1631)) ([3229a53](https://github.com/andymai/gridfinity-layout-tool/commit/3229a5347a58cf672a1bb44660d745d0da3913ca))

## [4.78.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.78.0...gridfinity-layout-tool-v4.78.1) (2026-05-11)

### Bug Fixes

- **bin-recommender:** apply Copilot review feedback from PR [#1627](https://github.com/andymai/gridfinity-layout-tool/issues/1627) ([#1629](https://github.com/andymai/gridfinity-layout-tool/issues/1629)) ([86a2d57](https://github.com/andymai/gridfinity-layout-tool/commit/86a2d57e3c05866b1350471774a684cf8e36b918))

## [4.78.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.77.0...gridfinity-layout-tool-v4.78.0) (2026-05-11)

### Features

- **bin-recommender:** pure-function library + Python training pipeline ([#1627](https://github.com/andymai/gridfinity-layout-tool/issues/1627)) ([7b3d440](https://github.com/andymai/gridfinity-layout-tool/commit/7b3d440b922b9ab695ee73d8986090ab49dd5659))

## [4.77.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.76.0...gridfinity-layout-tool-v4.77.0) (2026-05-11)

### Features

- **ml-telemetry:** emit per-label sizes on high-quality snapshots ([#1625](https://github.com/andymai/gridfinity-layout-tool/issues/1625)) ([1c0dd85](https://github.com/andymai/gridfinity-layout-tool/commit/1c0dd85edbf02995a0473a7083984dad0ea30dd1))

## [4.76.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.75.0...gridfinity-layout-tool-v4.76.0) (2026-05-09)

### Features

- **sync:** wire Delete account UI; meet Google OAuth brand verification ([#1622](https://github.com/andymai/gridfinity-layout-tool/issues/1622)) ([b7c2890](https://github.com/andymai/gridfinity-layout-tool/commit/b7c28906a3097e14d958db288f7471a0352f7919))

## [4.75.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.74.0...gridfinity-layout-tool-v4.75.0) (2026-05-09)

### Features

- **auth:** teach the dock that anonymous is a real mode ([#1620](https://github.com/andymai/gridfinity-layout-tool/issues/1620)) ([6647284](https://github.com/andymai/gridfinity-layout-tool/commit/6647284209ad8b7771122eb4e42f8c9cdce8c246))

## [4.74.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.73.1...gridfinity-layout-tool-v4.74.0) (2026-05-09)

### Features

- **auth:** modern UserDock in every sidebar; new Account tab ([#1618](https://github.com/andymai/gridfinity-layout-tool/issues/1618)) ([9a93bc3](https://github.com/andymai/gridfinity-layout-tool/commit/9a93bc349fb69587acede3afcda65ccf2fa8f167))

## [4.73.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.73.0...gridfinity-layout-tool-v4.73.1) (2026-05-08)

### Bug Fixes

- **analytics:** use posthog.captureException for valid $exception_list schema ([#1616](https://github.com/andymai/gridfinity-layout-tool/issues/1616)) ([7bfae55](https://github.com/andymai/gridfinity-layout-tool/commit/7bfae5547e8dcdc5b96667a509ff1c705be87082))

## [4.73.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.72.1...gridfinity-layout-tool-v4.73.0) (2026-05-08)

### Features

- **sync:** replace SYNC_UI_ENABLED build gate with cloud_sync Labs flag ([#1605](https://github.com/andymai/gridfinity-layout-tool/issues/1605)) ([f7d5a1d](https://github.com/andymai/gridfinity-layout-tool/commit/f7d5a1d3f4a7a3a1a95be11325900b3c96c32858))

## [4.72.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.72.0...gridfinity-layout-tool-v4.72.1) (2026-05-08)

### Bug Fixes

- **labs:** render EngineSelector in Settings → Labs tab ([#1608](https://github.com/andymai/gridfinity-layout-tool/issues/1608)) ([d554daf](https://github.com/andymai/gridfinity-layout-tool/commit/d554dafac584e37fe88db18085771423fdcc7daf))

## [4.72.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.71.0...gridfinity-layout-tool-v4.72.0) (2026-05-08)

### Features

- **labs:** segmented control for 3D engine selection ([#1606](https://github.com/andymai/gridfinity-layout-tool/issues/1606)) ([c25eeca](https://github.com/andymai/gridfinity-layout-tool/commit/c25eeca49110580eaa9cddd77bb9b7d38ebee765))

## [4.71.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.70.0...gridfinity-layout-tool-v4.71.0) (2026-05-08)

### Features

- **sync:** claim flow + explicit sign-out ([#1603](https://github.com/andymai/gridfinity-layout-tool/issues/1603)) ([b748c37](https://github.com/andymai/gridfinity-layout-tool/commit/b748c377162feaee0c8c4611414a36f2841a26f7))

## [4.70.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.69.0...gridfinity-layout-tool-v4.70.0) (2026-05-07)

### Features

- **sync:** boot wiring + offline toast + i18n (PR 4d) ([#1598](https://github.com/andymai/gridfinity-layout-tool/issues/1598)) ([37498d6](https://github.com/andymai/gridfinity-layout-tool/commit/37498d68adcc4539c45be83f4a754207554af521))

## [4.69.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.68.0...gridfinity-layout-tool-v4.69.0) (2026-05-07)

### Features

- **sync:** poller + periodic-poll trigger (PR 4c) ([#1597](https://github.com/andymai/gridfinity-layout-tool/issues/1597)) ([eb29f3d](https://github.com/andymai/gridfinity-layout-tool/commit/eb29f3dac4c59870d6b4507b2022b1b287fdde8d))

## [4.68.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.67.0...gridfinity-layout-tool-v4.68.0) (2026-05-07)

### Features

- **sync:** engine + DesignAdapter + push triggers (PR 4b) ([#1596](https://github.com/andymai/gridfinity-layout-tool/issues/1596)) ([693dd2a](https://github.com/andymai/gridfinity-layout-tool/commit/693dd2a19c724f0b15414b5ccf58fea5edad86bf))

## [4.67.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.66.0...gridfinity-layout-tool-v4.67.0) (2026-05-07)

### Features

- **sync:** client engine foundation — adapters, outbox, status store ([#1595](https://github.com/andymai/gridfinity-layout-tool/issues/1595)) ([ac2fa77](https://github.com/andymai/gridfinity-layout-tool/commit/ac2fa77341c130bef87fa3482a63cdbddae7b6d5))

## [4.66.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.65.0...gridfinity-layout-tool-v4.66.0) (2026-05-07)

### Features

- **sync:** add server endpoints for layouts/designs/manifest/export/account ([#1593](https://github.com/andymai/gridfinity-layout-tool/issues/1593)) ([0493b6f](https://github.com/andymai/gridfinity-layout-tool/commit/0493b6f045cdfd746e7822ca4e3f166582bc61e8))

## [4.65.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.64.0...gridfinity-layout-tool-v4.65.0) (2026-05-07)

### Features

- **auth:** add OAuth sign-in foundation (Google + GitHub) for sync ([#1591](https://github.com/andymai/gridfinity-layout-tool/issues/1591)) ([226e3f2](https://github.com/andymai/gridfinity-layout-tool/commit/226e3f2a964826a1d487240138bcb5ddd0c76fab))

## [4.64.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.63.0...gridfinity-layout-tool-v4.64.0) (2026-05-06)

### Features

- **result:** add ResultAsync wrapper and preserve unwrap cause ([#1589](https://github.com/andymai/gridfinity-layout-tool/issues/1589)) ([5c52679](https://github.com/andymai/gridfinity-layout-tool/commit/5c526799ecb8b3e10356c2f68a3aab30d70c4b0a))

## [4.63.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.62.1...gridfinity-layout-tool-v4.63.0) (2026-05-06)

### Features

- **i18n:** add Swedish (sv) locale ([#1587](https://github.com/andymai/gridfinity-layout-tool/issues/1587)) ([0c25e6a](https://github.com/andymai/gridfinity-layout-tool/commit/0c25e6a28e930fc382daef2b65c03082bd30b9f4))
- **i18n:** add Ukrainian (uk) locale ([#1585](https://github.com/andymai/gridfinity-layout-tool/issues/1585)) ([e243778](https://github.com/andymai/gridfinity-layout-tool/commit/e2437783b5918db096540930b6a465976b75618a))

## [4.62.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.62.0...gridfinity-layout-tool-v4.62.1) (2026-05-06)

### Bug Fixes

- **api:** security audit fixes (3 MED, 4 LOW) ([#1582](https://github.com/andymai/gridfinity-layout-tool/issues/1582)) ([aecb730](https://github.com/andymai/gridfinity-layout-tool/commit/aecb730720025afd359a69956e442a22fb8e9727))

## [4.62.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.61.0...gridfinity-layout-tool-v4.62.0) (2026-05-05)

### Features

- **generation:** add occt-wasm as opt-in third kernel (parity-verified) ([#1578](https://github.com/andymai/gridfinity-layout-tool/issues/1578)) ([6cd9381](https://github.com/andymai/gridfinity-layout-tool/commit/6cd93814f263f8e2764677b98c278efa691ea02d))

## [4.61.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.60.3...gridfinity-layout-tool-v4.61.0) (2026-05-05)

### Features

- **api:** add storage primitive layer for upcoming sync feature ([#1572](https://github.com/andymai/gridfinity-layout-tool/issues/1572)) ([d50c82b](https://github.com/andymai/gridfinity-layout-tool/commit/d50c82b2dd510082f956aa456448ba0596d79b3b))

## [4.60.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.60.2...gridfinity-layout-tool-v4.60.3) (2026-05-03)

### Bug Fixes

- **staging:** keep fractional-depth bins inside the stash grid ([#1570](https://github.com/andymai/gridfinity-layout-tool/issues/1570)) ([5517327](https://github.com/andymai/gridfinity-layout-tool/commit/5517327aee9aead6dfec18f92b39b508c35a6dae))

## [4.60.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.60.1...gridfinity-layout-tool-v4.60.2) (2026-05-01)

### Bug Fixes

- **baseplate:** scale orbit zoom-out cap to baseplate size ([#1568](https://github.com/andymai/gridfinity-layout-tool/issues/1568)) ([05360c3](https://github.com/andymai/gridfinity-layout-tool/commit/05360c35aa5824f6d5e6241e9476bc62651310f9))

## [4.60.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.60.0...gridfinity-layout-tool-v4.60.1) (2026-05-01)

### Bug Fixes

- **cqrs:** build cqrsMutations lazily to avoid chunk-init undefined bus ([#1563](https://github.com/andymai/gridfinity-layout-tool/issues/1563)) ([cbd8bf7](https://github.com/andymai/gridfinity-layout-tool/commit/cbd8bf7247cd787ce5aba2849cc36366c675bea4)), closes [#1558](https://github.com/andymai/gridfinity-layout-tool/issues/1558)

## [4.60.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.59.0...gridfinity-layout-tool-v4.60.0) (2026-05-01)

### Features

- **cqrs:** migrate remaining 5 library commands to v2 (library complete) ([#1560](https://github.com/andymai/gridfinity-layout-tool/issues/1560)) ([8458ade](https://github.com/andymai/gridfinity-layout-tool/commit/8458ade2154e803eb3e78d921a26984149fea004))

## [4.59.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.58.0...gridfinity-layout-tool-v4.59.0) (2026-05-01)

### Features

- **cqrs:** migrate 5 simpler library commands to v2 (library aggregate) ([#1557](https://github.com/andymai/gridfinity-layout-tool/issues/1557)) ([581ad16](https://github.com/andymai/gridfinity-layout-tool/commit/581ad164a77684e4e887abcf31495aa44e99a24d))

## [4.58.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.57.0...gridfinity-layout-tool-v4.58.0) (2026-05-01)

### Features

- **cqrs:** migrate drawer + 5 layout-metadata commands to v2 ([#1554](https://github.com/andymai/gridfinity-layout-tool/issues/1554)) ([ad46338](https://github.com/andymai/gridfinity-layout-tool/commit/ad46338ff97ce257cfc7d94a9803b71b1bdab6b7))

## [4.57.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.56.0...gridfinity-layout-tool-v4.57.0) (2026-05-01)

### Features

- **cqrs:** migrate category commands to v2 defineCommand ([#1552](https://github.com/andymai/gridfinity-layout-tool/issues/1552)) ([8b07781](https://github.com/andymai/gridfinity-layout-tool/commit/8b07781a6dc83fbe6a5fe25d1eac6bd955ce5fb6))

## [4.56.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.55.0...gridfinity-layout-tool-v4.56.0) (2026-05-01)

### Features

- **cqrs:** migrate layer commands to v2 defineCommand ([#1550](https://github.com/andymai/gridfinity-layout-tool/issues/1550)) ([fb32fe8](https://github.com/andymai/gridfinity-layout-tool/commit/fb32fe8d2b61d71dd01e5fa9894d7dc8d770fb4d))

## [4.55.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.54.0...gridfinity-layout-tool-v4.55.0) (2026-05-01)

### Features

- **cqrs:** migrate fill commands to v2; delete \_fillMeta side-channel ([#1548](https://github.com/andymai/gridfinity-layout-tool/issues/1548)) ([e030619](https://github.com/andymai/gridfinity-layout-tool/commit/e03061902d181f616ac7278336240bd2c7d9c124))

## [4.54.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.53.0...gridfinity-layout-tool-v4.54.0) (2026-05-01)

### Features

- **cqrs:** migrate bin.duplicate + bin.moveFromStaging to v2 ([#1546](https://github.com/andymai/gridfinity-layout-tool/issues/1546)) ([9918455](https://github.com/andymai/gridfinity-layout-tool/commit/99184557eae7f829b15e925760bc83e875da2f20))

## [4.53.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.52.0...gridfinity-layout-tool-v4.53.0) (2026-05-01)

### Features

- **cqrs:** migrate 5 simpler bin commands to v2 defineCommand ([#1544](https://github.com/andymai/gridfinity-layout-tool/issues/1544)) ([1fd34c4](https://github.com/andymai/gridfinity-layout-tool/commit/1fd34c460d72acd430a498a913c1330b8ada60e6))

## [4.52.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.51.2...gridfinity-layout-tool-v4.52.0) (2026-05-01)

### Features

- **cqrs:** v2 defineCommand foundations + type-inference tests ([#1539](https://github.com/andymai/gridfinity-layout-tool/issues/1539)) ([c445587](https://github.com/andymai/gridfinity-layout-tool/commit/c445587354c449f96b3c260986de5d1079b2ef84))

## [4.51.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.51.1...gridfinity-layout-tool-v4.51.2) (2026-05-01)

### Bug Fixes

- **analytics:** trackers follow-up review fixes ([#1522](https://github.com/andymai/gridfinity-layout-tool/issues/1522)) ([59f09da](https://github.com/andymai/gridfinity-layout-tool/commit/59f09da0581286ace95e3f1a23fbc5f2d65cd1d9))

## [4.51.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.51.0...gridfinity-layout-tool-v4.51.1) (2026-05-01)

### Bug Fixes

- **shell:** address mobile cloud-share follow-up review comments ([#1519](https://github.com/andymai/gridfinity-layout-tool/issues/1519)) ([7e6d093](https://github.com/andymai/gridfinity-layout-tool/commit/7e6d093df7474a660bb416dca6638a089f3d2d41))

## [4.51.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.50.0...gridfinity-layout-tool-v4.51.0) (2026-04-29)

### Features

- **bin-designer:** harden bin export against intermittent worker failures ([#1511](https://github.com/andymai/gridfinity-layout-tool/issues/1511)) ([54443be](https://github.com/andymai/gridfinity-layout-tool/commit/54443bed793db332bbfe16ae018d35f8bbd8d9eb))

## [4.50.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.49.5...gridfinity-layout-tool-v4.50.0) (2026-04-29)

### Features

- **bin-designer:** add click-lock lid as bin companion piece ([#1509](https://github.com/andymai/gridfinity-layout-tool/issues/1509)) ([7410e6e](https://github.com/andymai/gridfinity-layout-tool/commit/7410e6ee2c0f9c3a371e47a94474635f61121b2c))

## [4.49.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.49.4...gridfinity-layout-tool-v4.49.5) (2026-04-27)

### Bug Fixes

- **baseplate:** split planner reserves bed budget for dovetail tongues ([#1498](https://github.com/andymai/gridfinity-layout-tool/issues/1498)) ([#1499](https://github.com/andymai/gridfinity-layout-tool/issues/1499)) ([bb5e23f](https://github.com/andymai/gridfinity-layout-tool/commit/bb5e23f2d3aae9e674e9aa9fd063ce0903e89b12))

## [4.49.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.49.3...gridfinity-layout-tool-v4.49.4) (2026-04-27)

### Bug Fixes

- **baseplate:** repair mesh winding before STL export ([#1490](https://github.com/andymai/gridfinity-layout-tool/issues/1490)) ([#1493](https://github.com/andymai/gridfinity-layout-tool/issues/1493)) ([6a4270b](https://github.com/andymai/gridfinity-layout-tool/commit/6a4270b97c9c021ae9f7d09b8488a9556c14ffb1))

## [4.49.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.49.2...gridfinity-layout-tool-v4.49.3) (2026-04-26)

### Bug Fixes

- **generation:** restore angled support beneath stacking lip overhang ([#1491](https://github.com/andymai/gridfinity-layout-tool/issues/1491)) ([dc0e7d3](https://github.com/andymai/gridfinity-layout-tool/commit/dc0e7d3b143983551441bc0c658be88a2f7c7e32))
- **stryker:** exclude **dual-kernel** from mutation set ([#1488](https://github.com/andymai/gridfinity-layout-tool/issues/1488)) ([133a09b](https://github.com/andymai/gridfinity-layout-tool/commit/133a09b9a0394311cd250a83e07c0462f92dd116))

## [4.49.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.49.1...gridfinity-layout-tool-v4.49.2) (2026-04-26)

### Bug Fixes

- **ci:** unblock nightly mutation testing — bump dry-run timeout + cache hygiene ([#1482](https://github.com/andymai/gridfinity-layout-tool/issues/1482)) ([6aee4f8](https://github.com/andymai/gridfinity-layout-tool/commit/6aee4f89e3ee3df26f513ac1dbfd0f335cbae19f))

## [4.49.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.49.0...gridfinity-layout-tool-v4.49.1) (2026-04-26)

### Performance

- **baseplate:** instant direct-mesh preview while BREP runs ([#1450](https://github.com/andymai/gridfinity-layout-tool/issues/1450)) ([2a8cb8a](https://github.com/andymai/gridfinity-layout-tool/commit/2a8cb8a40ec58cebaa6fbaff59f2fb511e09bf8f))

## [4.49.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.48.1...gridfinity-layout-tool-v4.49.0) (2026-04-26)

### Features

- **pwa:** add tier-2 client-side update smoke gate ([#1479](https://github.com/andymai/gridfinity-layout-tool/issues/1479)) ([2b6b4a1](https://github.com/andymai/gridfinity-layout-tool/commit/2b6b4a1a732d40ba4af789a245976d82b10aebd1))

## [4.48.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.48.0...gridfinity-layout-tool-v4.48.1) (2026-04-26)

### Bug Fixes

- **pwa:** repair post-promote smoke + revert README smoke section ([#1477](https://github.com/andymai/gridfinity-layout-tool/issues/1477)) ([6f301b6](https://github.com/andymai/gridfinity-layout-tool/commit/6f301b6cdc01582f7519f7d50ed1330665f8e347))

## [4.48.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.9...gridfinity-layout-tool-v4.48.0) (2026-04-26)

### Features

- **pwa:** add tier-1 update smoke gate (CI) ([#1475](https://github.com/andymai/gridfinity-layout-tool/issues/1475)) ([2ef144b](https://github.com/andymai/gridfinity-layout-tool/commit/2ef144baf69c1ca7c7b49f6f100f32405291ff27))

## [4.47.9](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.8...gridfinity-layout-tool-v4.47.9) (2026-04-26)

### Bug Fixes

- **baseplate:** solid-infill slicing — broken STL winding heuristic ([#1472](https://github.com/andymai/gridfinity-layout-tool/issues/1472)) ([#1473](https://github.com/andymai/gridfinity-layout-tool/issues/1473)) ([32f89cf](https://github.com/andymai/gridfinity-layout-tool/commit/32f89cf0fb842d24cabd0c2849dfb69b249cc00a))

## [4.47.8](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.7...gridfinity-layout-tool-v4.47.8) (2026-04-26)

### Bug Fixes

- **analytics:** defer DEFAULT_CATEGORIES read to avoid blank-page on boot ([#1467](https://github.com/andymai/gridfinity-layout-tool/issues/1467)) ([600573a](https://github.com/andymai/gridfinity-layout-tool/commit/600573a2024f60388e1eae86d099288e9a57d119))

## [4.47.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.6...gridfinity-layout-tool-v4.47.7) (2026-04-25)

### Bug Fixes

- **baseplate:** editable input fields for all padding steppers ([#1451](https://github.com/andymai/gridfinity-layout-tool/issues/1451)) ([6579fbb](https://github.com/andymai/gridfinity-layout-tool/commit/6579fbb00701cad2d1533aa3f7a7c0707fde9f06))

## [4.47.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.5...gridfinity-layout-tool-v4.47.6) (2026-04-24)

### Bug Fixes

- **generation:** respect custom heightUnitMm in bin export ([#1448](https://github.com/andymai/gridfinity-layout-tool/issues/1448)) ([dcd3fac](https://github.com/andymai/gridfinity-layout-tool/commit/dcd3fac8c4b0409ab5c3c237a33609c8042b3208))

## [4.47.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.4...gridfinity-layout-tool-v4.47.5) (2026-04-24)

### Bug Fixes

- **baseplate:** complexity-aware generation timeout + tagged boolean errors ([#1446](https://github.com/andymai/gridfinity-layout-tool/issues/1446)) ([c05e9ac](https://github.com/andymai/gridfinity-layout-tool/commit/c05e9aca2718b9b9236b6844fc9cba9cba76d711))

## [4.47.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.3...gridfinity-layout-tool-v4.47.4) (2026-04-22)

### Performance

- **generation:** speed up custom-shape bin regen ([#1442](https://github.com/andymai/gridfinity-layout-tool/issues/1442)) ([cf2f08f](https://github.com/andymai/gridfinity-layout-tool/commit/cf2f08fb18fe928e31a02e96c7c77c7b4d94f094))

## [4.47.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.2...gridfinity-layout-tool-v4.47.3) (2026-04-22)

### Bug Fixes

- **geometry,hooks:** wall pattern mirror + divider overlap + subscription consolidation ([#1437](https://github.com/andymai/gridfinity-layout-tool/issues/1437)) ([25c1d08](https://github.com/andymai/gridfinity-layout-tool/commit/25c1d08000e4c5fe766c068f8766b7292e928942))

## [4.47.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.1...gridfinity-layout-tool-v4.47.2) (2026-04-22)

### Bug Fixes

- **collab:** race + stale closure + remote-undo absorption ([#1436](https://github.com/andymai/gridfinity-layout-tool/issues/1436)) ([0154477](https://github.com/andymai/gridfinity-layout-tool/commit/01544770f679ceae73ab456a6a17f5ecd4f5724d))

## [4.47.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.47.0...gridfinity-layout-tool-v4.47.1) (2026-04-22)

### Bug Fixes

- **storage:** address review findings from [#1432](https://github.com/andymai/gridfinity-layout-tool/issues/1432) ([#1434](https://github.com/andymai/gridfinity-layout-tool/issues/1434)) ([6b137c2](https://github.com/andymai/gridfinity-layout-tool/commit/6b137c29a661b71e7f084438ea57d3860a1d74cf))
- **storage:** four atomicity bugs that leak data or corrupt state ([#1432](https://github.com/andymai/gridfinity-layout-tool/issues/1432)) ([5db2c13](https://github.com/andymai/gridfinity-layout-tool/commit/5db2c13dc63500c23e4cd7facc6ac9305520ec37))

## [4.47.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.46.1...gridfinity-layout-tool-v4.47.0) (2026-04-21)

### Features

- **baseplate:** unify top panel into single Dimensions section ([#1430](https://github.com/andymai/gridfinity-layout-tool/issues/1430)) ([6475d75](https://github.com/andymai/gridfinity-layout-tool/commit/6475d75023fad50d3fc9c048b9efe62cfc0549b9))

## [4.46.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.46.0...gridfinity-layout-tool-v4.46.1) (2026-04-21)

### Bug Fixes

- stacking lip missing from STL export after split preview ([#1424](https://github.com/andymai/gridfinity-layout-tool/issues/1424)) ([1da4e83](https://github.com/andymai/gridfinity-layout-tool/commit/1da4e837a419482c994d0b3fe666564cbea28be3))

## [4.46.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.45.1...gridfinity-layout-tool-v4.46.0) (2026-04-21)

### Features

- **bin-designer:** polygon-aware wall patterns on custom bin shapes ([#1427](https://github.com/andymai/gridfinity-layout-tool/issues/1427)) ([4be1e7b](https://github.com/andymai/gridfinity-layout-tool/commit/4be1e7ba96751cb19e9b82644b6aa7163bb353b0))

## [4.45.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.45.0...gridfinity-layout-tool-v4.45.1) (2026-04-21)

### Performance

- **bin-designer:** cache split + deferred commits for hex pattern + cutout timeouts ([#1425](https://github.com/andymai/gridfinity-layout-tool/issues/1425)) ([e58de58](https://github.com/andymai/gridfinity-layout-tool/commit/e58de58dc9b10ee3348ec7c855775d4a9db9aff2))

## [4.45.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.44.0...gridfinity-layout-tool-v4.45.0) (2026-04-21)

### Features

- **bin-designer:** polygon-aware handle cutouts on custom bin shapes ([#1422](https://github.com/andymai/gridfinity-layout-tool/issues/1422)) ([622f820](https://github.com/andymai/gridfinity-layout-tool/commit/622f8203853aa505a6870171346031c6b429ef43))

## [4.44.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.43.0...gridfinity-layout-tool-v4.44.0) (2026-04-21)

### Features

- **bin-designer:** polygon-aware wall cutouts on custom bin shapes ([#1420](https://github.com/andymai/gridfinity-layout-tool/issues/1420)) ([a7397b3](https://github.com/andymai/gridfinity-layout-tool/commit/a7397b3f9c396a11d505e7c147edff411ed844a9))

## [4.43.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.42.0...gridfinity-layout-tool-v4.43.0) (2026-04-21)

### Features

- **bin-designer:** mask-aware cutouts for non-rectangular footprints ([#1418](https://github.com/andymai/gridfinity-layout-tool/issues/1418)) ([74fc80b](https://github.com/andymai/gridfinity-layout-tool/commit/74fc80bec982dd425c286abfddfe90e3647f1b6d))

## [4.42.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.41.0...gridfinity-layout-tool-v4.42.0) (2026-04-21)

### Features

- **bin-designer:** shape editor for non-rectangular bin footprints ([#1415](https://github.com/andymai/gridfinity-layout-tool/issues/1415)) ([6982bfe](https://github.com/andymai/gridfinity-layout-tool/commit/6982bfea4c8949a753d5cc4b5101f20b334fb607))

## [4.41.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.40.5...gridfinity-layout-tool-v4.41.0) (2026-04-20)

### Features

- **generation:** support non-rectangular bin footprints via cellMask ([#1386](https://github.com/andymai/gridfinity-layout-tool/issues/1386)) ([2da27ba](https://github.com/andymai/gridfinity-layout-tool/commit/2da27ba527d6aac983c0cdf9932384ce0cdc5894))

## [4.40.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.40.4...gridfinity-layout-tool-v4.40.5) (2026-04-20)

### Bug Fixes

- **baseplate:** overlap dovetail tongue into slab to prevent solid-infill export ([#1411](https://github.com/andymai/gridfinity-layout-tool/issues/1411)) ([d6775bd](https://github.com/andymai/gridfinity-layout-tool/commit/d6775bd60936db41f5943ff1ead15d4e9afa1789))

## [4.40.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.40.3...gridfinity-layout-tool-v4.40.4) (2026-04-20)

### Bug Fixes

- **bin-designer:** split oversized bins into minimum equal pieces ([#1404](https://github.com/andymai/gridfinity-layout-tool/issues/1404)) ([d96b842](https://github.com/andymai/gridfinity-layout-tool/commit/d96b842d16e3fbd90c6cd052fafda5cfab303249)), closes [#1400](https://github.com/andymai/gridfinity-layout-tool/issues/1400)

## [4.40.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.40.2...gridfinity-layout-tool-v4.40.3) (2026-04-20)

### Bug Fixes

- **designer,baseplate:** unclip language dropdown in page headers ([#1402](https://github.com/andymai/gridfinity-layout-tool/issues/1402)) ([a8b1f72](https://github.com/andymai/gridfinity-layout-tool/commit/a8b1f722084f2af52b45b13c6dd407129ef34152)), closes [#1399](https://github.com/andymai/gridfinity-layout-tool/issues/1399)

## [4.40.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.40.1...gridfinity-layout-tool-v4.40.2) (2026-04-19)

### Bug Fixes

- **mutation-testing:** relax vite fs.strict so Stryker sandbox can resolve WASM asset imports ([#1396](https://github.com/andymai/gridfinity-layout-tool/issues/1396)) ([081c0f5](https://github.com/andymai/gridfinity-layout-tool/commit/081c0f5b08656771ce3d03fbaedac08c0d92ba10))

## [4.40.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.40.0...gridfinity-layout-tool-v4.40.1) (2026-04-18)

### Bug Fixes

- **bin-designer:** shrink-to-fit long bin names in 3D preview ([#1390](https://github.com/andymai/gridfinity-layout-tool/issues/1390)) ([615ddf9](https://github.com/andymai/gridfinity-layout-tool/commit/615ddf9aba2bf22f923ab9e70c3decffcc3dd1cf))

## [4.40.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.39.2...gridfinity-layout-tool-v4.40.0) (2026-04-18)

### Features

- **export:** default export format to STL instead of 3MF ([#1388](https://github.com/andymai/gridfinity-layout-tool/issues/1388)) ([404562f](https://github.com/andymai/gridfinity-layout-tool/commit/404562f686ad3c7b35fda84b27b5eba5e96e49ba))

## [4.39.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.39.1...gridfinity-layout-tool-v4.39.2) (2026-04-17)

### Bug Fixes

- **bin-designer:** stop pinch-zoom from snapping camera back to isometric on mobile ([#1384](https://github.com/andymai/gridfinity-layout-tool/issues/1384)) ([4cd4570](https://github.com/andymai/gridfinity-layout-tool/commit/4cd457032a24f22ad6d4c0b8d053b0f7f12ac072))

## [4.39.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.39.0...gridfinity-layout-tool-v4.39.1) (2026-04-16)

### Bug Fixes

- **generation:** use loft for stacking lip on all kernels ([#1380](https://github.com/andymai/gridfinity-layout-tool/issues/1380)) ([a6a5218](https://github.com/andymai/gridfinity-layout-tool/commit/a6a5218d60c388de30bdf5f34f4f4b047cea9627))

## [4.39.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.38.1...gridfinity-layout-tool-v4.39.0) (2026-04-15)

### Features

- add fit-to-page option for print layout ([#1378](https://github.com/andymai/gridfinity-layout-tool/issues/1378)) ([8af52a3](https://github.com/andymai/gridfinity-layout-tool/commit/8af52a3fb1626f957eef7de0e16834671decf017))
- add per-piece dovetail inversion for split baseplates ([#1376](https://github.com/andymai/gridfinity-layout-tool/issues/1376)) ([07f0b60](https://github.com/andymai/gridfinity-layout-tool/commit/07f0b606891dde6771f08c86ea04f66525a4900e))

## [4.38.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.38.0...gridfinity-layout-tool-v4.38.1) (2026-04-15)

### Bug Fixes

- prevent OOM and WASM leaks in baseplate generator ([#1373](https://github.com/andymai/gridfinity-layout-tool/issues/1373)) ([d825a81](https://github.com/andymai/gridfinity-layout-tool/commit/d825a81d57da98d29c88167abf213dec2599abba))

## [4.38.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.11...gridfinity-layout-tool-v4.38.0) (2026-04-13)

### Features

- add animated bin transitions in 3D preview ([#1369](https://github.com/andymai/gridfinity-layout-tool/issues/1369)) ([d4d36a7](https://github.com/andymai/gridfinity-layout-tool/commit/d4d36a77c97f3ae488eeb106cd2173f51f544e79))

## [4.37.11](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.10...gridfinity-layout-tool-v4.37.11) (2026-04-13)

### Bug Fixes

- floor max grid units to 0.5 increments for half-bin mode ([#1361](https://github.com/andymai/gridfinity-layout-tool/issues/1361)) ([97f53dc](https://github.com/andymai/gridfinity-layout-tool/commit/97f53dcbfa75d4ded5531693fef2cbe53ec130fc))

## [4.37.10](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.9...gridfinity-layout-tool-v4.37.10) (2026-04-13)

### Bug Fixes

- harden store mutations, geometry guard, and error handling ([#1358](https://github.com/andymai/gridfinity-layout-tool/issues/1358)) ([523f4ea](https://github.com/andymai/gridfinity-layout-tool/commit/523f4eac96a9fc285f6841a8a04026a32c5b2d1e))

## [4.37.9](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.8...gridfinity-layout-tool-v4.37.9) (2026-04-12)

### Bug Fixes

- **generation:** ensure clip depth covers hex prism extrusion at thick walls ([#1354](https://github.com/andymai/gridfinity-layout-tool/issues/1354)) ([#1355](https://github.com/andymai/gridfinity-layout-tool/issues/1355)) ([8405f57](https://github.com/andymai/gridfinity-layout-tool/commit/8405f577fb332fa541e929c7f304e52aa0bed68c))

## [4.37.8](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.7...gridfinity-layout-tool-v4.37.8) (2026-04-12)

### Bug Fixes

- **generation:** fix honeycomb pattern at divider-wall junctions ([#1351](https://github.com/andymai/gridfinity-layout-tool/issues/1351)) ([cf4c3d2](https://github.com/andymai/gridfinity-layout-tool/commit/cf4c3d2340e0f81472e68e16147f9ec85ec28512))

## [4.37.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.6...gridfinity-layout-tool-v4.37.7) (2026-04-11)

### Bug Fixes

- **generation:** block honeycomb pattern at divider-wall junctions ([#1348](https://github.com/andymai/gridfinity-layout-tool/issues/1348)) ([5ad5336](https://github.com/andymai/gridfinity-layout-tool/commit/5ad53360b21781719716ff6518524fdcc4d618ea))

## [4.37.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.5...gridfinity-layout-tool-v4.37.6) (2026-04-11)

### Bug Fixes

- **bin-designer:** use diameter instead of radius for magnet/screw UI ([#1346](https://github.com/andymai/gridfinity-layout-tool/issues/1346)) ([dbeef9e](https://github.com/andymai/gridfinity-layout-tool/commit/dbeef9e02ac3c891a142a7a622772a76827ee89b))

## [4.37.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.4...gridfinity-layout-tool-v4.37.5) (2026-04-09)

### Bug Fixes

- **generation:** export retry + PostHog telemetry for [#1339](https://github.com/andymai/gridfinity-layout-tool/issues/1339) failures ([#1342](https://github.com/andymai/gridfinity-layout-tool/issues/1342)) ([0eff596](https://github.com/andymai/gridfinity-layout-tool/commit/0eff596eadbdf2c0a78d5b13306c87f7e988c08e))

## [4.37.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.3...gridfinity-layout-tool-v4.37.4) (2026-04-09)

### Bug Fixes

- **generation:** full-fidelity regeneration for exports ([#1339](https://github.com/andymai/gridfinity-layout-tool/issues/1339)) ([#1340](https://github.com/andymai/gridfinity-layout-tool/issues/1340)) ([9b52816](https://github.com/andymai/gridfinity-layout-tool/commit/9b5281690996f1a7fe0cad7651e5ec1ad60048ac))

## [4.37.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.2...gridfinity-layout-tool-v4.37.3) (2026-04-08)

### Bug Fixes

- **generation:** plug remaining WASM leaks in shellStage and dividerExport ([#1336](https://github.com/andymai/gridfinity-layout-tool/issues/1336)) ([2ce7dee](https://github.com/andymai/gridfinity-layout-tool/commit/2ce7dee2d08f220d8543ba15ececda2e596b44de))

## [4.37.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.1...gridfinity-layout-tool-v4.37.2) (2026-04-08)

### Bug Fixes

- **generation:** plug WASM handle leaks causing memory access OOB in bin designer ([#1334](https://github.com/andymai/gridfinity-layout-tool/issues/1334)) ([038aaff](https://github.com/andymai/gridfinity-layout-tool/commit/038aaffbae46436fa97cb171e82cb8a3c065684f))

## [4.37.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.37.0...gridfinity-layout-tool-v4.37.1) (2026-04-07)

### Bug Fixes

- **ci:** invoke vitest directly so -u actually updates snapshots on PRs ([#1329](https://github.com/andymai/gridfinity-layout-tool/issues/1329)) ([4534477](https://github.com/andymai/gridfinity-layout-tool/commit/45344776a77abb0c85b61c68846c1653b270b0f8))

## [4.37.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.36.6...gridfinity-layout-tool-v4.37.0) (2026-04-05)

### Features

- support asymmetric print bed sizes (width × depth) ([#1323](https://github.com/andymai/gridfinity-layout-tool/issues/1323)) ([5202855](https://github.com/andymai/gridfinity-layout-tool/commit/5202855c3c67bacb029487c70e324b6fea330aab))

## [4.36.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.36.5...gridfinity-layout-tool-v4.36.6) (2026-04-04)

### Bug Fixes

- **ci:** pass -u on PR shards so missing snapshots don't fail ([#1321](https://github.com/andymai/gridfinity-layout-tool/issues/1321)) ([b456ba4](https://github.com/andymai/gridfinity-layout-tool/commit/b456ba4a11a0dbae0ce07557ab71b86de4fd6e78))

## [4.36.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.36.4...gridfinity-layout-tool-v4.36.5) (2026-04-04)

### Bug Fixes

- **export:** fix 3MF blob corruption from unsafe ArrayBuffer access ([#1319](https://github.com/andymai/gridfinity-layout-tool/issues/1319)) ([0390765](https://github.com/andymai/gridfinity-layout-tool/commit/039076536064c67b14384e91ad32e683fcd4de96))

## [4.36.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.36.3...gridfinity-layout-tool-v4.36.4) (2026-04-04)

### Bug Fixes

- **ci:** pass --update on main so vitest writes fresh snapshots ([8f9078f](https://github.com/andymai/gridfinity-layout-tool/commit/8f9078fc761083f064d668470935135b8d6ec502))

## [4.36.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.36.2...gridfinity-layout-tool-v4.36.3) (2026-04-04)

### Bug Fixes

- **ci:** pass --update on main so vitest writes fresh snapshots ([10be545](https://github.com/andymai/gridfinity-layout-tool/commit/10be545cd3b570a55e2292d1492f860451dfc05b))

## [4.36.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.36.1...gridfinity-layout-tool-v4.36.2) (2026-04-03)

### Bug Fixes

- **ci:** delete stale scenario snapshots for CI regeneration ([3d1fccb](https://github.com/andymai/gridfinity-layout-tool/commit/3d1fccb77409d78373100b47b132d9c677b277f8))

## [4.36.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.36.0...gridfinity-layout-tool-v4.36.1) (2026-04-03)

### Bug Fixes

- **generation:** eliminate wall-to-lip seam ([#1314](https://github.com/andymai/gridfinity-layout-tool/issues/1314)) ([54210ce](https://github.com/andymai/gridfinity-layout-tool/commit/54210cefb0b14f82eafe9e8700f259b108b6667b))

## [4.36.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.35.3...gridfinity-layout-tool-v4.36.0) (2026-04-03)

### Features

- **labs:** experimental kernel disclaimer in 3D previews ([#1311](https://github.com/andymai/gridfinity-layout-tool/issues/1311)) ([36aa91b](https://github.com/andymai/gridfinity-layout-tool/commit/36aa91b0cda3b41684d2942c37244e6aed1063a3))

## [4.35.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.35.2...gridfinity-layout-tool-v4.35.3) (2026-03-31)

### Bug Fixes

- **generation:** stacking lip overhang on rectangular bins ([#1306](https://github.com/andymai/gridfinity-layout-tool/issues/1306)) ([76832cb](https://github.com/andymai/gridfinity-layout-tool/commit/76832cb8e0434ea7116da4e742f07d8133afddbd))

## [4.35.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.35.1...gridfinity-layout-tool-v4.35.2) (2026-03-30)

### Bug Fixes

- **bin-designer:** allow closer pinch-zoom on mobile preview ([#1303](https://github.com/andymai/gridfinity-layout-tool/issues/1303)) ([8abcacf](https://github.com/andymai/gridfinity-layout-tool/commit/8abcacfe950df3b86b7826d389f512529fd312bb))
- **bin-designer:** disable label tabs at 2u bin height ([#1305](https://github.com/andymai/gridfinity-layout-tool/issues/1305)) ([e548495](https://github.com/andymai/gridfinity-layout-tool/commit/e5484951614958ccf5d8acd09710114e106b2b01))

## [4.35.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.35.0...gridfinity-layout-tool-v4.35.1) (2026-03-30)

### Bug Fixes

- **onboarding:** skip welcome modal on deep-link routes ([#1301](https://github.com/andymai/gridfinity-layout-tool/issues/1301)) ([38550a0](https://github.com/andymai/gridfinity-layout-tool/commit/38550a01472e09ff955afd2effa0ee56c6bd8ef2))

## [4.35.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.34.4...gridfinity-layout-tool-v4.35.0) (2026-03-28)

### Features

- **generation:** aesthetic divider-cutout blending ([#1289](https://github.com/andymai/gridfinity-layout-tool/issues/1289)) ([c44da70](https://github.com/andymai/gridfinity-layout-tool/commit/c44da702a8c516bc8517bedd3aa7332a01cdbd80))

## [4.34.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.34.3...gridfinity-layout-tool-v4.34.4) (2026-03-28)

### Bug Fixes

- **labs:** responsive toggles + updated copy ([#1287](https://github.com/andymai/gridfinity-layout-tool/issues/1287)) ([11a56c5](https://github.com/andymai/gridfinity-layout-tool/commit/11a56c59b916830dec724a4fe8d173d6e5fb807a))

## [4.34.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.34.2...gridfinity-layout-tool-v4.34.3) (2026-03-28)

### Bug Fixes

- **baseplate:** respect fractional values in padding and dimension display ([#1284](https://github.com/andymai/gridfinity-layout-tool/issues/1284)) ([2aec81a](https://github.com/andymai/gridfinity-layout-tool/commit/2aec81aa0bc2f33367d403655496a4960e311ebb))

## [4.34.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.34.1...gridfinity-layout-tool-v4.34.2) (2026-03-28)

### Bug Fixes

- **tests:** add missing trackEvent to 12 incomplete posthog mocks ([#1281](https://github.com/andymai/gridfinity-layout-tool/issues/1281)) ([faacb1c](https://github.com/andymai/gridfinity-layout-tool/commit/faacb1c72e26f4d11a21703e8424e4a89307788c))

## [4.34.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.34.0...gridfinity-layout-tool-v4.34.1) (2026-03-28)

### Bug Fixes

- **generation:** recover from worker crashes and generation timeouts ([#1279](https://github.com/andymai/gridfinity-layout-tool/issues/1279)) ([8f3776b](https://github.com/andymai/gridfinity-layout-tool/commit/8f3776b6dcae72ac3f426c746d011c029e074f18))

## [4.34.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.33.0...gridfinity-layout-tool-v4.34.0) (2026-03-28)

### Features

- **undo:** show smart undo/redo toasts with action descriptions ([#1277](https://github.com/andymai/gridfinity-layout-tool/issues/1277)) ([2f92910](https://github.com/andymai/gridfinity-layout-tool/commit/2f929109e716d60cd1b23846a2d4cadd53250787))

## [4.33.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.32.2...gridfinity-layout-tool-v4.33.0) (2026-03-27)

### Features

- **cqrs:** complete CQRS adoption with library, designer, restore, and UI commands ([#1269](https://github.com/andymai/gridfinity-layout-tool/issues/1269)) ([09d87a0](https://github.com/andymai/gridfinity-layout-tool/commit/09d87a03ee432948939336215a7a8970a08f25cd))

## [4.32.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.32.1...gridfinity-layout-tool-v4.32.2) (2026-03-27)

### Bug Fixes

- **routing:** add Vercel rewrites for /designer and /baseplate SPA routes ([#1266](https://github.com/andymai/gridfinity-layout-tool/issues/1266)) ([97c608f](https://github.com/andymai/gridfinity-layout-tool/commit/97c608f528042bdc5e39901690013fec1be6b289))

## [4.32.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.32.0...gridfinity-layout-tool-v4.32.1) (2026-03-26)

### Bug Fixes

- **bin-designer:** resolve Immer proxy revocation in history operations ([#1264](https://github.com/andymai/gridfinity-layout-tool/issues/1264)) ([5f72b92](https://github.com/andymai/gridfinity-layout-tool/commit/5f72b9242cf7d38cf90bb9cb20f54f63a99d0f01))

## [4.32.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.31.0...gridfinity-layout-tool-v4.32.0) (2026-03-26)

### Features

- **colors:** redesign multi-color UI with direct color pickers ([#1257](https://github.com/andymai/gridfinity-layout-tool/issues/1257)) ([2f8454f](https://github.com/andymai/gridfinity-layout-tool/commit/2f8454fb46aaa4bacdb3858b8f7ab3b963598fa9))

## [4.31.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.30.0...gridfinity-layout-tool-v4.31.0) (2026-03-26)

### Features

- combine bin and divider exports into single download ([#1251](https://github.com/andymai/gridfinity-layout-tool/issues/1251)) ([#1259](https://github.com/andymai/gridfinity-layout-tool/issues/1259)) ([76e944c](https://github.com/andymai/gridfinity-layout-tool/commit/76e944c590b1c533deaf4c8b8a022ac25aa5bb68))

## [4.30.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.29.1...gridfinity-layout-tool-v4.30.0) (2026-03-25)

### Features

- **bin-designer:** multi-color UX — visual swatch palette + featureColors persistence ([#1253](https://github.com/andymai/gridfinity-layout-tool/issues/1253)) ([a65157d](https://github.com/andymai/gridfinity-layout-tool/commit/a65157d9cac4a60ba225dbba5d06d66da11b4230))

## [4.29.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.29.0...gridfinity-layout-tool-v4.29.1) (2026-03-25)

### Performance

- **generation:** tighten preview tessellation for smoother 3D preview ([#1255](https://github.com/andymai/gridfinity-layout-tool/issues/1255)) ([4c6d43c](https://github.com/andymai/gridfinity-layout-tool/commit/4c6d43ca5da92af32967ae227a05cae01b9a9ecb))

## [4.29.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.28.2...gridfinity-layout-tool-v4.29.0) (2026-03-25)

### Features

- redesign handle cutouts with shapes, multi-handle, and per-side controls ([#1252](https://github.com/andymai/gridfinity-layout-tool/issues/1252)) ([5f490c6](https://github.com/andymai/gridfinity-layout-tool/commit/5f490c6fba0add32a236053c7baed3ea22b6a75a))

## [4.28.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.28.1...gridfinity-layout-tool-v4.28.2) (2026-03-25)

### Performance

- **baseplate:** deduplicate identical split pieces ([#1249](https://github.com/andymai/gridfinity-layout-tool/issues/1249)) ([15b983f](https://github.com/andymai/gridfinity-layout-tool/commit/15b983f39418f24bf2eebb82f0609055bf0cce58))

## [4.28.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.28.0...gridfinity-layout-tool-v4.28.1) (2026-03-25)

### Performance

- deduplicate identical generation requests in bridge ([#1247](https://github.com/andymai/gridfinity-layout-tool/issues/1247)) ([586c480](https://github.com/andymai/gridfinity-layout-tool/commit/586c48019ae8e258a0a6389c0aa35ed606d607ee))

## [4.28.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.27.0...gridfinity-layout-tool-v4.28.0) (2026-03-25)

### Features

- **handles:** graduate handle holes out of labs ([#1244](https://github.com/andymai/gridfinity-layout-tool/issues/1244)) ([33e2d6d](https://github.com/andymai/gridfinity-layout-tool/commit/33e2d6d49900a56b5d2321a4b38c1c5fa87931da))

## [4.27.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.26.0...gridfinity-layout-tool-v4.27.0) (2026-03-25)

### Features

- **generation:** add border around handles in honeycomb wall pattern ([#1241](https://github.com/andymai/gridfinity-layout-tool/issues/1241)) ([c2f7925](https://github.com/andymai/gridfinity-layout-tool/commit/c2f792544c690fb444781dee79c0b61643ac33ce))

## [4.26.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.25.1...gridfinity-layout-tool-v4.26.0) (2026-03-24)

### Features

- **handles:** replace ledge handles with through-hole grip cutouts ([#1237](https://github.com/andymai/gridfinity-layout-tool/issues/1237)) ([ee94d94](https://github.com/andymai/gridfinity-layout-tool/commit/ee94d94bf7fc8422b2c1cb7070f151a75e026adc))

## [4.25.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.25.0...gridfinity-layout-tool-v4.25.1) (2026-03-24)

### Bug Fixes

- **handles:** split handles around wall cutouts to prevent topology gaps ([#1235](https://github.com/andymai/gridfinity-layout-tool/issues/1235)) ([27e35e2](https://github.com/andymai/gridfinity-layout-tool/commit/27e35e2fdba5ff505f962de71edd6f1b199c8dd0))

## [4.25.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.24.0...gridfinity-layout-tool-v4.25.0) (2026-03-24)

### Features

- **cqrs:** promote undo to always-on, add batch(), remove useUndoableAction ([#1231](https://github.com/andymai/gridfinity-layout-tool/issues/1231)) ([4060a01](https://github.com/andymai/gridfinity-layout-tool/commit/4060a01d61bf3724a7d32ec0a7f0b8b279bd1d9e))

## [4.24.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.23.2...gridfinity-layout-tool-v4.24.0) (2026-03-24)

### Features

- **cqrs:** event-driven selection pruning subscriber ([#1228](https://github.com/andymai/gridfinity-layout-tool/issues/1228)) ([23e4c67](https://github.com/andymai/gridfinity-layout-tool/commit/23e4c675d6c3500376e4f7f95ee981d6f0458923))

## [4.23.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.23.1...gridfinity-layout-tool-v4.23.2) (2026-03-24)

### Bug Fixes

- svg ry attribute, label tab test regression, brepkit stats guard ([#1225](https://github.com/andymai/gridfinity-layout-tool/issues/1225)) ([e9ee3a6](https://github.com/andymai/gridfinity-layout-tool/commit/e9ee3a618a81ac442131ed1674fd970ff1226ba6))

## [4.23.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.23.0...gridfinity-layout-tool-v4.23.1) (2026-03-24)

### Bug Fixes

- address unresolved PR review comments from recent merges ([#1224](https://github.com/andymai/gridfinity-layout-tool/issues/1224)) ([6dc4807](https://github.com/andymai/gridfinity-layout-tool/commit/6dc4807bd743a9531a0004da1fffd1e857b259b6))

## [4.23.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.22.0...gridfinity-layout-tool-v4.23.0) (2026-03-24)

### Features

- **design-system:** redesign sliders with custom Slider primitive and editable value badge ([#1222](https://github.com/andymai/gridfinity-layout-tool/issues/1222)) ([662b6da](https://github.com/andymai/gridfinity-layout-tool/commit/662b6da1e0a4975c4268dc21247a4b06b95d3694))

## [4.22.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.21.3...gridfinity-layout-tool-v4.22.0) (2026-03-23)

### Features

- **privacy:** respect browser Do Not Track and Global Privacy Control signals ([#1219](https://github.com/andymai/gridfinity-layout-tool/issues/1219)) ([f8ef009](https://github.com/andymai/gridfinity-layout-tool/commit/f8ef00906d211e7b6222bcb31f922ae0a9bdd2e5))

## [4.21.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.21.2...gridfinity-layout-tool-v4.21.3) (2026-03-23)

### Bug Fixes

- **generation:** extend label tab support to reach shelf front edge ([#1206](https://github.com/andymai/gridfinity-layout-tool/issues/1206)) ([a1b14d5](https://github.com/andymai/gridfinity-layout-tool/commit/a1b14d531edb8c6c6e0c9f1e1852cbc797a63233))

## [4.21.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.21.1...gridfinity-layout-tool-v4.21.2) (2026-03-23)

### Bug Fixes

- standardize disabled opacity, focus rings, icon alignment, modal overlays, and labs reactivity ([#1203](https://github.com/andymai/gridfinity-layout-tool/issues/1203)) ([b3badcf](https://github.com/andymai/gridfinity-layout-tool/commit/b3badcfcc3a6b06d87e975957a31234383bf3189))

## [4.21.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.21.0...gridfinity-layout-tool-v4.21.1) (2026-03-23)

### Bug Fixes

- post-merge polish for SVG import and wall patterns ([#1201](https://github.com/andymai/gridfinity-layout-tool/issues/1201)) ([0954e44](https://github.com/andymai/gridfinity-layout-tool/commit/0954e44b4e4250acfafef02fd4efeaf3e9f152f4))

## [4.21.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.20.1...gridfinity-layout-tool-v4.21.0) (2026-03-23)

### Features

- **generation:** solid border around wall cutouts in honeycomb pattern ([#1199](https://github.com/andymai/gridfinity-layout-tool/issues/1199)) ([8ce8945](https://github.com/andymai/gridfinity-layout-tool/commit/8ce894555948caed97c2488103111a71b76f41fe))

## [4.20.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.20.0...gridfinity-layout-tool-v4.20.1) (2026-03-23)

### Performance

- **generation:** upgrade brepjs to v14 and optimize hex wall pattern ([#1196](https://github.com/andymai/gridfinity-layout-tool/issues/1196)) ([845e2f2](https://github.com/andymai/gridfinity-layout-tool/commit/845e2f22d1fd625d1f68ded0d8e314aeb6e6e1e7))

## [4.20.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.19.0...gridfinity-layout-tool-v4.20.0) (2026-03-22)

### Features

- **bin-designer:** add SVG file import for custom cutouts ([#1194](https://github.com/andymai/gridfinity-layout-tool/issues/1194)) ([64a6850](https://github.com/andymai/gridfinity-layout-tool/commit/64a6850ef619ba98693b14b9c24d45cebdb3cd17))

## [4.19.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.18.3...gridfinity-layout-tool-v4.19.0) (2026-03-22)

### Features

- **bin-designer:** multi-color 3MF export ([#1182](https://github.com/andymai/gridfinity-layout-tool/issues/1182)) ([f79a60a](https://github.com/andymai/gridfinity-layout-tool/commit/f79a60af2844ebf5d65519da2916944d33bf5a2e))

### Bug Fixes

- **ci:** use -- separator for pnpm shard arg forwarding ([#1193](https://github.com/andymai/gridfinity-layout-tool/issues/1193)) ([e28d8d2](https://github.com/andymai/gridfinity-layout-tool/commit/e28d8d266473024b5c19fc0360884a05af78ee56))

### Performance

- **ci:** shard PR unit tests across 2 parallel runners ([#1191](https://github.com/andymai/gridfinity-layout-tool/issues/1191)) ([15ab9e3](https://github.com/andymai/gridfinity-layout-tool/commit/15ab9e35f3bfe8b8f5381984700e2b47ab4fa970))

## [4.18.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.18.2...gridfinity-layout-tool-v4.18.3) (2026-03-22)

### Bug Fixes

- **bin-designer:** add bottom padding to export dialog ([#1189](https://github.com/andymai/gridfinity-layout-tool/issues/1189)) ([9710caa](https://github.com/andymai/gridfinity-layout-tool/commit/9710caa1779c39fd50daba312077f77c48273891))

## [4.18.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.18.1...gridfinity-layout-tool-v4.18.2) (2026-03-22)

### Bug Fixes

- use configurable gridUnitMm in generation pipeline ([#1187](https://github.com/andymai/gridfinity-layout-tool/issues/1187)) ([3c33cfc](https://github.com/andymai/gridfinity-layout-tool/commit/3c33cfc7967b5537bfd9278f06afdd4fc6b501c9))

## [4.18.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.18.0...gridfinity-layout-tool-v4.18.1) (2026-03-22)

### Performance

- **ci:** optimize unit test speed with workspace split ([#1185](https://github.com/andymai/gridfinity-layout-tool/issues/1185)) ([116a4a6](https://github.com/andymai/gridfinity-layout-tool/commit/116a4a69079bdeed7457e44f0920a141abd31e7c))

## [4.18.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.17.2...gridfinity-layout-tool-v4.18.0) (2026-03-22)

### Features

- **baseplate:** click-to-edit mm dimensions ([#1181](https://github.com/andymai/gridfinity-layout-tool/issues/1181)) ([d1b25bf](https://github.com/andymai/gridfinity-layout-tool/commit/d1b25bf113c8d3ad59ea6507809bc65b9273883b))

## [4.17.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.17.1...gridfinity-layout-tool-v4.17.2) (2026-03-22)

### Bug Fixes

- make fillet support concave (less material) instead of convex bulge ([#1177](https://github.com/andymai/gridfinity-layout-tool/issues/1177)) ([eadee5a](https://github.com/andymai/gridfinity-layout-tool/commit/eadee5a13dcf7cd17d73a029c98bc17a08a85d0e))

## [4.17.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.17.0...gridfinity-layout-tool-v4.17.1) (2026-03-22)

### Bug Fixes

- **baseplate:** prevent lightweight floor overhangs and reduce pad size ([#1175](https://github.com/andymai/gridfinity-layout-tool/issues/1175)) ([2c6064b](https://github.com/andymai/gridfinity-layout-tool/commit/2c6064b1f087b6e592e41afee89918b6acd39902))

## [4.17.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.16.1...gridfinity-layout-tool-v4.17.0) (2026-03-22)

### Features

- **baseplate:** lightweight floor with cross-shaped cutout ([#1172](https://github.com/andymai/gridfinity-layout-tool/issues/1172)) ([13fb101](https://github.com/andymai/gridfinity-layout-tool/commit/13fb1012f4705cf28003e81bb33d6642f2a3369f))

### Bug Fixes

- position label tab fillet support under shelf ([#1171](https://github.com/andymai/gridfinity-layout-tool/issues/1171)) ([4dafd83](https://github.com/andymai/gridfinity-layout-tool/commit/4dafd830446f5bb478e835062b56fa2a53991eee))

## [4.16.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.16.0...gridfinity-layout-tool-v4.16.1) (2026-03-22)

### Bug Fixes

- use catch-all rewrite for PostHog proxy routes ([#1169](https://github.com/andymai/gridfinity-layout-tool/issues/1169)) ([8db20e9](https://github.com/andymai/gridfinity-layout-tool/commit/8db20e96a621a8f16d0283d17a93e81f9fc4116d))

## [4.16.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.15.1...gridfinity-layout-tool-v4.16.0) (2026-03-22)

### Features

- **split:** replace connectors with FDM-friendly scarf lap floor joint ([#1166](https://github.com/andymai/gridfinity-layout-tool/issues/1166)) ([97d4460](https://github.com/andymai/gridfinity-layout-tool/commit/97d44600a7f9d0b6fc7963c5dbc54b5f30ccc164))

## [4.15.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.15.0...gridfinity-layout-tool-v4.15.1) (2026-03-21)

### Bug Fixes

- align box corner radius and lip fillet with Gridfinity spec ([#1164](https://github.com/andymai/gridfinity-layout-tool/issues/1164)) ([31aaadb](https://github.com/andymai/gridfinity-layout-tool/commit/31aaadbd092c02189f3a23ec46a14d74a59444b4))

## [4.15.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.14.0...gridfinity-layout-tool-v4.15.0) (2026-03-21)

### Features

- add wall cutout positioning and fix split connector tab clipping ([#1162](https://github.com/andymai/gridfinity-layout-tool/issues/1162)) ([a049a48](https://github.com/andymai/gridfinity-layout-tool/commit/a049a48bef703c46b9fbc2db3d9724bc8eb219a7))

## [4.14.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.13.0...gridfinity-layout-tool-v4.14.0) (2026-03-21)

### Features

- gate handle ledges behind labs feature flag ([#1160](https://github.com/andymai/gridfinity-layout-tool/issues/1160)) ([f4cf594](https://github.com/andymai/gridfinity-layout-tool/commit/f4cf5948019fef18f0902909f55aa399947b97d5))

## [4.13.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.12.2...gridfinity-layout-tool-v4.13.0) (2026-03-21)

### Features

- add interior handle ledges and fillet label tab support ([#1105](https://github.com/andymai/gridfinity-layout-tool/issues/1105)) ([#1158](https://github.com/andymai/gridfinity-layout-tool/issues/1158)) ([b250d96](https://github.com/andymai/gridfinity-layout-tool/commit/b250d9691117a1107ba0bf455ba8f76bd28990b8))

## [4.12.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.12.1...gridfinity-layout-tool-v4.12.2) (2026-03-20)

### Bug Fixes

- split bin export geometry and seamless wall connectors ([#1156](https://github.com/andymai/gridfinity-layout-tool/issues/1156)) ([e317948](https://github.com/andymai/gridfinity-layout-tool/commit/e317948f9a95f7d650d1ab1ff8d70a8e3b24eaa2))

## [4.12.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.12.0...gridfinity-layout-tool-v4.12.1) (2026-03-20)

### Bug Fixes

- add security headers, restrict PostHog proxy, block source maps ([#1154](https://github.com/andymai/gridfinity-layout-tool/issues/1154)) ([7210166](https://github.com/andymai/gridfinity-layout-tool/commit/7210166aa885091dcf254de353261564d350e3f8))

## [4.12.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.11.1...gridfinity-layout-tool-v4.12.0) (2026-03-20)

### Features

- add exploded layer view to 3D preview ([#1150](https://github.com/andymai/gridfinity-layout-tool/issues/1150)) ([9d8cc22](https://github.com/andymai/gridfinity-layout-tool/commit/9d8cc22ca680a17b7bfe801913a3daf66bb1de2f))
- add PWA install and UTM parameter analytics tracking ([#1153](https://github.com/andymai/gridfinity-layout-tool/issues/1153)) ([8f4c56d](https://github.com/andymai/gridfinity-layout-tool/commit/8f4c56d2f41fd8b6e91695b44b419843c071c8de))

## [4.11.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.11.0...gridfinity-layout-tool-v4.11.1) (2026-03-20)

### Bug Fixes

- speed up honeycomb wall + wall cutout generation 3.6× ([#1148](https://github.com/andymai/gridfinity-layout-tool/issues/1148)) ([9f59224](https://github.com/andymai/gridfinity-layout-tool/commit/9f59224901fe139e2c7ae60944a9cbbec42b80e6))

## [4.11.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.10.5...gridfinity-layout-tool-v4.11.0) (2026-03-20)

### Features

- add selection toolbar with alignment and bulk actions ([#1145](https://github.com/andymai/gridfinity-layout-tool/issues/1145)) ([87e4093](https://github.com/andymai/gridfinity-layout-tool/commit/87e409369a004c805de6191fe759dcf47853c7e9))

## [4.10.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.10.4...gridfinity-layout-tool-v4.10.5) (2026-03-19)

### Bug Fixes

- posthog-driven product improvements ([#1140](https://github.com/andymai/gridfinity-layout-tool/issues/1140)) ([ed2bda0](https://github.com/andymai/gridfinity-layout-tool/commit/ed2bda0c3bf685a6d3d90b738bc275ab43b55baa))

## [4.10.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.10.3...gridfinity-layout-tool-v4.10.4) (2026-03-19)

### Bug Fixes

- exempt instructional animations from app-level reduce motion ([#1138](https://github.com/andymai/gridfinity-layout-tool/issues/1138)) ([6e6cfc6](https://github.com/andymai/gridfinity-layout-tool/commit/6e6cfc62c16b389bbf02b1389fc0c4091745a045))

## [4.10.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.10.2...gridfinity-layout-tool-v4.10.3) (2026-03-19)

### Internationalization

- rewrite labs settings copy for hobbyist audience ([#1136](https://github.com/andymai/gridfinity-layout-tool/issues/1136)) ([bf63940](https://github.com/andymai/gridfinity-layout-tool/commit/bf63940080a2c2dbb57d8a70009f9cd87fa72c0e))

## [4.10.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.10.1...gridfinity-layout-tool-v4.10.2) (2026-03-19)

### Bug Fixes

- stabilize flaky scenario and performance tests in full-suite runs ([#1134](https://github.com/andymai/gridfinity-layout-tool/issues/1134)) ([07b3d82](https://github.com/andymai/gridfinity-layout-tool/commit/07b3d82475fdafee2b398710fad8a2b4ea92bf5d))

## [4.10.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.10.0...gridfinity-layout-tool-v4.10.1) (2026-03-19)

### Bug Fixes

- harden runtime error handling for Immer proxies, IndexedDB, and WebGL ([#1132](https://github.com/andymai/gridfinity-layout-tool/issues/1132)) ([1d48d3d](https://github.com/andymai/gridfinity-layout-tool/commit/1d48d3db83fe750253fdc445a0eb506b0f43cbc7))

## [4.10.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.9.5...gridfinity-layout-tool-v4.10.0) (2026-03-19)

### Features

- unify header support links across all desktop views ([#1130](https://github.com/andymai/gridfinity-layout-tool/issues/1130)) ([910a6f7](https://github.com/andymai/gridfinity-layout-tool/commit/910a6f76808519e20283af00c3a3d5eeccd7e19f))

## [4.9.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.9.4...gridfinity-layout-tool-v4.9.5) (2026-03-18)

### Bug Fixes

- **parity:** relax bbox tolerance to 1.5mm for lip height difference ([50ae52c](https://github.com/andymai/gridfinity-layout-tool/commit/50ae52c5a044cb4cb1ad74a765af677ab9951bce))

## [4.9.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.9.3...gridfinity-layout-tool-v4.9.4) (2026-03-18)

### Bug Fixes

- **parity:** use relaxed validation for brepkit topology stats ([1a11b2a](https://github.com/andymai/gridfinity-layout-tool/commit/1a11b2a0c5f312408868998dfa7406349591c11c))

## [4.9.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.9.2...gridfinity-layout-tool-v4.9.3) (2026-03-18)

### Bug Fixes

- **parity:** pre-compute bounds to avoid disposed handle error ([5a82f34](https://github.com/andymai/gridfinity-layout-tool/commit/5a82f345bc7aebbb65ee754869f5c9994fe096e2))

## [4.9.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.9.1...gridfinity-layout-tool-v4.9.2) (2026-03-17)

### Bug Fixes

- add explicit WASM shape disposal to generation caches ([#1124](https://github.com/andymai/gridfinity-layout-tool/issues/1124)) ([38faac6](https://github.com/andymai/gridfinity-layout-tool/commit/38faac6916a2d2824e5ea25442e7ee54f1c99456))

## [4.9.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.9.0...gridfinity-layout-tool-v4.9.1) (2026-03-16)

### Bug Fixes

- resolve 4 Dependabot security alerts via pnpm overrides ([#1115](https://github.com/andymai/gridfinity-layout-tool/issues/1115)) ([10788ae](https://github.com/andymai/gridfinity-layout-tool/commit/10788ae280f548fe04418cddf5661a9d3b5ef7cb))

## [4.9.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.8.1...gridfinity-layout-tool-v4.9.0) (2026-03-15)

### Features

- cqrs maturation — versioning, validation, undo middleware, retry queue ([#1112](https://github.com/andymai/gridfinity-layout-tool/issues/1112)) ([5252565](https://github.com/andymai/gridfinity-layout-tool/commit/52525654fac123f3fe336dc090f454ba7bc7beb8))

## [4.8.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.8.0...gridfinity-layout-tool-v4.8.1) (2026-03-13)

### Bug Fixes

- split export coplanar cut plane drops walls/lip ([#1091](https://github.com/andymai/gridfinity-layout-tool/issues/1091)) ([#1095](https://github.com/andymai/gridfinity-layout-tool/issues/1095)) ([e9f8e83](https://github.com/andymai/gridfinity-layout-tool/commit/e9f8e838512661ff6bcd048e2122fc2ac562ad72))

## [4.8.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.7.0...gridfinity-layout-tool-v4.8.0) (2026-03-12)

### Features

- add brepkit shell volume diagnostic tests and topology parity improvements ([#1092](https://github.com/andymai/gridfinity-layout-tool/issues/1092)) ([03aec45](https://github.com/andymai/gridfinity-layout-tool/commit/03aec45a9951b405252bedd3a3ae00c8c8501543))

## [4.7.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.6.1...gridfinity-layout-tool-v4.7.0) (2026-03-11)

### Features

- bump brepkit-wasm to v1.0.6 with visual parity tests ([#1086](https://github.com/andymai/gridfinity-layout-tool/issues/1086)) ([05e37e1](https://github.com/andymai/gridfinity-layout-tool/commit/05e37e15bf10013dee22662bd4fd0a7be0ad4829))

## [4.6.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.6.0...gridfinity-layout-tool-v4.6.1) (2026-03-11)

### Bug Fixes

- reject 0.5×0.5 bin footprint as invalid ([#1084](https://github.com/andymai/gridfinity-layout-tool/issues/1084)) ([944f448](https://github.com/andymai/gridfinity-layout-tool/commit/944f4480bab01c8e0c4b82ad8b8b9f9582f78a0a))

## [4.6.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.5.0...gridfinity-layout-tool-v4.6.0) (2026-03-11)

### Features

- add brepkit-wasm as alternative geometry kernel via Labs flag ([#1080](https://github.com/andymai/gridfinity-layout-tool/issues/1080)) ([84f0c5e](https://github.com/andymai/gridfinity-layout-tool/commit/84f0c5ed4962db1d762d129b76e2f3ac81331361))

## [4.5.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.4.0...gridfinity-layout-tool-v4.5.0) (2026-03-09)

### Features

- add branded unit types for compile-time unit safety ([#1075](https://github.com/andymai/gridfinity-layout-tool/issues/1075)) ([11a30ce](https://github.com/andymai/gridfinity-layout-tool/commit/11a30ce1f3c651719337a52853b12447760b2f88))

## [4.4.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.3.1...gridfinity-layout-tool-v4.4.0) (2026-03-09)

### Features

- add cqrs command bus and event sourcing infrastructure ([#1073](https://github.com/andymai/gridfinity-layout-tool/issues/1073)) ([7c6d2b5](https://github.com/andymai/gridfinity-layout-tool/commit/7c6d2b5cbe4dc00022c8a8c5c5313bb7b17e32c2))

## [4.3.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.3.0...gridfinity-layout-tool-v4.3.1) (2026-03-08)

### Bug Fixes

- remove What's New changelog feature ([#1071](https://github.com/andymai/gridfinity-layout-tool/issues/1071)) ([abe433d](https://github.com/andymai/gridfinity-layout-tool/commit/abe433df5e3a0757aeb0ed46aa1f516d4d56d7a3))

## [4.3.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.2.1...gridfinity-layout-tool-v4.3.0) (2026-03-08)

### Features

- benchmark infra and kernel swap for brepjs migration ([#1069](https://github.com/andymai/gridfinity-layout-tool/issues/1069)) ([f719a8c](https://github.com/andymai/gridfinity-layout-tool/commit/f719a8ce8b367ea0f351553c47fd5ef7d6c11a20))

## [4.2.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.2.0...gridfinity-layout-tool-v4.2.1) (2026-03-08)

### Bug Fixes

- dynamic modal title per tab, add seed changelog entries ([#1067](https://github.com/andymai/gridfinity-layout-tool/issues/1067)) ([387ab9d](https://github.com/andymai/gridfinity-layout-tool/commit/387ab9da8cce934d51cd28d46d772c34db0c7302))

## [4.2.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.1.2...gridfinity-layout-tool-v4.2.0) (2026-03-08)

### Features

- engagement-gated feedback nudges, Ko-fi prompts, and changelog ([#1065](https://github.com/andymai/gridfinity-layout-tool/issues/1065)) ([80adaa7](https://github.com/andymai/gridfinity-layout-tool/commit/80adaa766850ebb0dd103b11829f9e370abea594))

## [4.1.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.1.1...gridfinity-layout-tool-v4.1.2) (2026-03-05)

### Bug Fixes

- **baseplate:** default camera to top view, fix padding stepper width ([#1057](https://github.com/andymai/gridfinity-layout-tool/issues/1057)) ([6c44961](https://github.com/andymai/gridfinity-layout-tool/commit/6c449616ed25db8315e672ed9d7f02a12506ce5f))

## [4.1.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.1.0...gridfinity-layout-tool-v4.1.1) (2026-03-05)

### Bug Fixes

- revert version from 5.0.0 to 4.1.0 ([47e7f90](https://github.com/andymai/gridfinity-layout-tool/commit/47e7f90a681f7625d744298041a9bab9d3b07e16))

## [5.0.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.1.0...gridfinity-layout-tool-v5.0.0) (2026-03-04)

### ⚠ BREAKING CHANGES

- topOffset is now a global setting in cutoutConfig, not per-cutout

### Features

- add AbortSignal cancellation for mid-operation generation abort ([#640](https://github.com/andymai/gridfinity-layout-tool/issues/640)) ([ac1cb55](https://github.com/andymai/gridfinity-layout-tool/commit/ac1cb550102caf3855985848a286fa7f40e0f242))
- add alignment connectors to split bin exports ([#1004](https://github.com/andymai/gridfinity-layout-tool/issues/1004)) ([c1361b2](https://github.com/andymai/gridfinity-layout-tool/commit/c1361b2af466613bbfa1ffb98813ec39468e36c7))
- add branded ID types for compile-time type safety ([7918752](https://github.com/andymai/gridfinity-layout-tool/commit/791875291220fefb0301caa6ab953a8356dc0dcf))
- add bulk export/import for all layouts ([#802](https://github.com/andymai/gridfinity-layout-tool/issues/802)) ([a6c5bc7](https://github.com/andymai/gridfinity-layout-tool/commit/a6c5bc75aeed22e68fba71751bf9982c2f085afc))
- add constraint resolution engine for bin designer ([#693](https://github.com/andymai/gridfinity-layout-tool/issues/693)) ([053273e](https://github.com/andymai/gridfinity-layout-tool/commit/053273e59fc27ef4a93737bd7073447d49fcf1d0))
- add design system with CVA-based component architecture ([#618](https://github.com/andymai/gridfinity-layout-tool/issues/618)) ([91ae9a3](https://github.com/andymai/gridfinity-layout-tool/commit/91ae9a3c2619dab3bf178686eefbb43772e66668))
- add face origin provenance pipeline (brepjs 8.3.0) ([#763](https://github.com/andymai/gridfinity-layout-tool/issues/763)) ([7fbc59a](https://github.com/andymai/gridfinity-layout-tool/commit/7fbc59ad171446dcbfa41e4f36b7091786a58fb5))
- add feedback UI with GitHub Issue creation ([#722](https://github.com/andymai/gridfinity-layout-tool/issues/722)) ([707580d](https://github.com/andymai/gridfinity-layout-tool/commit/707580d0f748adc2d1f81d6cc4ceaec89cd7a6a4))
- add flat floor (no socket) base option to bin designer ([#621](https://github.com/andymai/gridfinity-layout-tool/issues/621)) ([f3bdaa6](https://github.com/andymai/gridfinity-layout-tool/commit/f3bdaa6e80d5e4a4ef3640109e4a31e7f8add50e))
- add flip horizontal/vertical to cutout editor ([#1047](https://github.com/andymai/gridfinity-layout-tool/issues/1047)) ([70a35f3](https://github.com/andymai/gridfinity-layout-tool/commit/70a35f359c9eef5a1303a8ea64aa6d8358ddb9f7))
- add half sockets option for bins ([#659](https://github.com/andymai/gridfinity-layout-tool/issues/659)) ([1973458](https://github.com/andymai/gridfinity-layout-tool/commit/19734585b9e6e12f46a0d97b09da83ad3f3ca105))
- add half-lap wall connectors for thin walls (&lt; 1.4mm) ([#1029](https://github.com/andymai/gridfinity-layout-tool/issues/1029)) ([c98410f](https://github.com/andymai/gridfinity-layout-tool/commit/c98410f4107fe1bb7b546518191554584161ac17))
- add honeycomb wall cutouts to bin designer ([#589](https://github.com/andymai/gridfinity-layout-tool/issues/589)) ([b5fe8a2](https://github.com/andymai/gridfinity-layout-tool/commit/b5fe8a2a2144eb60e3716b080c9c3759b6ec23c6))
- add i18n untranslated values check and translate ~1,200 locale strings ([#571](https://github.com/andymai/gridfinity-layout-tool/issues/571)) ([78407b4](https://github.com/andymai/gridfinity-layout-tool/commit/78407b4de0ff9eaef4b55d97c67369891b20f2bb))
- add multi-format export (STL / STEP / 3MF) to bin designer ([#683](https://github.com/andymai/gridfinity-layout-tool/issues/683)) ([7f62eae](https://github.com/andymai/gridfinity-layout-tool/commit/7f62eae34f85311bc6f84955b4020344e6596c16))
- add pen tool for freeform path cutouts ([#685](https://github.com/andymai/gridfinity-layout-tool/issues/685)) ([ca16505](https://github.com/andymai/gridfinity-layout-tool/commit/ca165058dc21634cad4e1358388f2500be97020f))
- add ruler measurement tool to cutout editor ([#706](https://github.com/andymai/gridfinity-layout-tool/issues/706)) ([31e9d0d](https://github.com/andymai/gridfinity-layout-tool/commit/31e9d0d9bef8c4da04c70f4c8688409416fea559))
- add scoop and funnel wall cutout shapes ([523439e](https://github.com/andymai/gridfinity-layout-tool/commit/523439e651483dba11153a326ec167e25b7c0196))
- add shape cutouts for solid bins in bin designer ([#629](https://github.com/andymai/gridfinity-layout-tool/issues/629)) ([f5fb107](https://github.com/andymai/gridfinity-layout-tool/commit/f5fb107a0f9a8e888f6dee004dfe8b5bd1c378f2))
- add solid parameter to BaseConfig for future cutouts support ([#624](https://github.com/andymai/gridfinity-layout-tool/issues/624)) ([9a9ecad](https://github.com/andymai/gridfinity-layout-tool/commit/9a9ecade822cf58ff8087c93898bc2b89a02d77a))
- add Storage dashboard tab in Settings ([#801](https://github.com/andymai/gridfinity-layout-tool/issues/801)) ([60447b7](https://github.com/andymai/gridfinity-layout-tool/commit/60447b7d5382b76d35165645842102a6df66c112))
- add wall cutout feature to bin designer ([cdd1fe0](https://github.com/andymai/gridfinity-layout-tool/commit/cdd1fe05d629ce48e8b859610d2af0f0d14e36ec))
- add wall cutout feature to bin designer ([#707](https://github.com/andymai/gridfinity-layout-tool/issues/707)) ([8675067](https://github.com/andymai/gridfinity-layout-tool/commit/86750678196951e561d02a4d615c49fccc727ae0))
- always show ToolSwitcher in baseplate generator header ([#1019](https://github.com/andymai/gridfinity-layout-tool/issues/1019)) ([8e6f0e8](https://github.com/andymai/gridfinity-layout-tool/commit/8e6f0e894632cc9ab5e9c8fcf1bb30d134d08082))
- **analytics:** replace Vercel heartbeat with rich PostHog heartbeat ([#886](https://github.com/andymai/gridfinity-layout-tool/issues/886)) ([ec2070f](https://github.com/andymai/gridfinity-layout-tool/commit/ec2070f8dcbc49c88bca9764eed918dcace53739))
- **api:** add hourly cron to clean up expired slicer-temp blobs ([#848](https://github.com/andymai/gridfinity-layout-tool/issues/848)) ([4bac1f8](https://github.com/andymai/gridfinity-layout-tool/commit/4bac1f86a3c1c10eb4524b6d20e6d9af3cd4c294))
- auto-clean localStorage layout backups ([#800](https://github.com/andymai/gridfinity-layout-tool/issues/800)) ([6391445](https://github.com/andymai/gridfinity-layout-tool/commit/6391445e4d37feea3aa1be6a72cdbfc749e4ed58))
- auto-enable half-bin mode on fractional grid input ([#634](https://github.com/andymai/gridfinity-layout-tool/issues/634)) ([908cc5b](https://github.com/andymai/gridfinity-layout-tool/commit/908cc5bee1649ebb9f6f86769c158808284b58ac))
- **baseplate:** 3D preview visual polish ([#939](https://github.com/andymai/gridfinity-layout-tool/issues/939)) ([7860d29](https://github.com/andymai/gridfinity-layout-tool/commit/7860d297c333b6164fd72b1778b2648b9ef8285b))
- **baseplate:** add custom grid size with "Synced with layout" toggle ([#918](https://github.com/andymai/gridfinity-layout-tool/issues/918)) ([fa18138](https://github.com/andymai/gridfinity-layout-tool/commit/fa181380a560f59b0226b425702fc13c75e48972))
- **baseplate:** add dovetail connectors for split baseplate pieces ([#900](https://github.com/andymai/gridfinity-layout-tool/issues/900)) ([0e36ab9](https://github.com/andymai/gridfinity-layout-tool/commit/0e36ab9850cb77de24c6c4a665890af1f1b7f657))
- **baseplate:** add edge lines, improve tessellation, and polish 3D preview ([#925](https://github.com/andymai/gridfinity-layout-tool/issues/925)) ([985d314](https://github.com/andymai/gridfinity-layout-tool/commit/985d3146e9bcdd86e9dad032df1c374629df0264))
- **baseplate:** add magnet holes and direct mesh generator ([#896](https://github.com/andymai/gridfinity-layout-tool/issues/896)) ([d7804c4](https://github.com/andymai/gridfinity-layout-tool/commit/d7804c48bfc1bd454439b568f94cba0ce60027ee))
- **baseplate:** add standalone baseplate generator ([#892](https://github.com/andymai/gridfinity-layout-tool/issues/892)) ([94c8f49](https://github.com/andymai/gridfinity-layout-tool/commit/94c8f49d5492c3b05c33c51e1430d1ee8f66eb5e))
- **baseplate:** graduate generator and add SEO landing page ([#937](https://github.com/andymai/gridfinity-layout-tool/issues/937)) ([7a54033](https://github.com/andymai/gridfinity-layout-tool/commit/7a5403395f3d3ec281c884b81a621a51f1759771))
- **baseplate:** improve panel hierarchy, loading UX, and section transitions ([#944](https://github.com/andymai/gridfinity-layout-tool/issues/944)) ([4262810](https://github.com/andymai/gridfinity-layout-tool/commit/426281021610e285f7a092e9e5676a3a6f8ef2e1))
- **baseplate:** replace greedy 1D split with optimal 2D tiling ([#898](https://github.com/andymai/gridfinity-layout-tool/issues/898)) ([a18622c](https://github.com/andymai/gridfinity-layout-tool/commit/a18622c868e183aeb9211532a231d5bbde4eef27))
- **baseplate:** shared ExportDialog with parallel export and slicer integration ([#932](https://github.com/andymai/gridfinity-layout-tool/issues/932)) ([2a8dfe1](https://github.com/andymai/gridfinity-layout-tool/commit/2a8dfe1daec3f2d780e9ce30f5e1c4f90212ad0d))
- **baseplate:** spatial padding schematic for edge padding section ([#935](https://github.com/andymai/gridfinity-layout-tool/issues/935)) ([994fcac](https://github.com/andymai/gridfinity-layout-tool/commit/994fcac178791a6d2c5c6ab2e01b02b152fbd554))
- **bin-designer:** add Open in Slicer deep-link export ([#846](https://github.com/andymai/gridfinity-layout-tool/issues/846)) ([39d70df](https://github.com/andymai/gridfinity-layout-tool/commit/39d70df3ca6e33b5e7684389e3bba8763f8bd08f))
- **bin-designer:** auto-enable half-bin mode when fractional dimension is typed ([#893](https://github.com/andymai/gridfinity-layout-tool/issues/893)) ([d26a4bc](https://github.com/andymai/gridfinity-layout-tool/commit/d26a4bcc4ef822e6943370e872c535c715dcf2c3))
- **bin-designer:** cutout editor UX polish ([#964](https://github.com/andymai/gridfinity-layout-tool/issues/964)) ([8abacea](https://github.com/andymai/gridfinity-layout-tool/commit/8abacea39c0b32c7ca2123fd8e7391165cd00279))
- **bin-designer:** improve cutout editor onboarding and discoverability ([#962](https://github.com/andymai/gridfinity-layout-tool/issues/962)) ([fb059c7](https://github.com/andymai/gridfinity-layout-tool/commit/fb059c77e50e4812f33a3a13680edc8123455531))
- **bin-designer:** pattern registry architecture and dropdown UI ([#614](https://github.com/andymai/gridfinity-layout-tool/issues/614)) ([d68158b](https://github.com/andymai/gridfinity-layout-tool/commit/d68158b1f37aed1e858418f0fa9ac5ae6b7e11e5))
- branded ID types for compile-time type safety ([#567](https://github.com/andymai/gridfinity-layout-tool/issues/567)) ([cee698c](https://github.com/andymai/gridfinity-layout-tool/commit/cee698ca3ba0e6020b6c2e6d64f0e3b879a3932f))
- **design-linking:** auto-sync linked bin design dimensions ([#812](https://github.com/andymai/gridfinity-layout-tool/issues/812)) ([e31a86c](https://github.com/andymai/gridfinity-layout-tool/commit/e31a86c826c85aa87253ad034199d7f424090104))
- **export:** make 3MF the default export format ([#966](https://github.com/andymai/gridfinity-layout-tool/issues/966)) ([a4bc7af](https://github.com/andymai/gridfinity-layout-tool/commit/a4bc7af9fe15e46b8e226ab4cac49b0a747e18a1))
- **feedback:** llm-enriched issue creation with priority and duplicate detection ([#731](https://github.com/andymai/gridfinity-layout-tool/issues/731)) ([cd4ea84](https://github.com/andymai/gridfinity-layout-tool/commit/cd4ea847ec07988a59d57b991b6aa9b484317301))
- finger scoop with stacking lip alignment ([#668](https://github.com/andymai/gridfinity-layout-tool/issues/668)) ([cf4cdcc](https://github.com/andymai/gridfinity-layout-tool/commit/cf4cdcc5ae8010546862a9ef53e7d4ad2f18da43))
- **generation:** add magnet support for half-unit bins and baseplates ([#920](https://github.com/andymai/gridfinity-layout-tool/issues/920)) ([f4081a0](https://github.com/andymai/gridfinity-layout-tool/commit/f4081a0fbb7557133ba4d6b926bb6ec09df953c8))
- **generation:** add multi-threaded WASM support for OpenCascade ([#600](https://github.com/andymai/gridfinity-layout-tool/issues/600)) ([0a3487b](https://github.com/andymai/gridfinity-layout-tool/commit/0a3487bb9acbd65a7967c164b78041a368780354))
- **generation:** indexedDB WASM module caching + shared pool compilation ([#950](https://github.com/andymai/gridfinity-layout-tool/issues/950)) ([980f8ae](https://github.com/andymai/gridfinity-layout-tool/commit/980f8ae36ed3e9c764c3ec73de0a1009c9784fee))
- **generation:** rotate honeycomb hex cutouts to pointy-top orientation ([#606](https://github.com/andymai/gridfinity-layout-tool/issues/606)) ([de4a067](https://github.com/andymai/gridfinity-layout-tool/commit/de4a067183884f9ab1a8df674759668d660fa740))
- **generation:** shared BridgeManager with WASM preloading ([#948](https://github.com/andymai/gridfinity-layout-tool/issues/948)) ([9b0d0bb](https://github.com/andymai/gridfinity-layout-tool/commit/9b0d0bbe571050f2297348a7f11c9879054d21e4))
- **generation:** upgrade to brepjs 4.0.3 with minification-safe isShape3D ([7b540d8](https://github.com/andymai/gridfinity-layout-tool/commit/7b540d8389a5aee713596ddd1fcd12b4da199572))
- **i18n:** consolidate redundant keys and remove 152 orphaned translations ([#843](https://github.com/andymai/gridfinity-layout-tool/issues/843)) ([aec5e9a](https://github.com/andymai/gridfinity-layout-tool/commit/aec5e9a949b1c97ace78a0a5cf1aa2081fa5c071))
- **i18n:** localize bin designer loading messages ([#551](https://github.com/andymai/gridfinity-layout-tool/issues/551)) ([83364ea](https://github.com/andymai/gridfinity-layout-tool/commit/83364ea05e860b7e4f9a3636295e73fd9b2cba88))
- improve auto scoop radius with height-aware formula and resolved display ([#671](https://github.com/andymai/gridfinity-layout-tool/issues/671)) ([7ba7847](https://github.com/andymai/gridfinity-layout-tool/commit/7ba78477bfc60d099c0bcfacd77ac241e51fa887))
- improve divider export with descriptive filenames ([fd78b59](https://github.com/andymai/gridfinity-layout-tool/commit/fd78b5931edc64e8b3ac1790b12b72a5db1399df))
- improve print time/filament estimates with enhanced volume calc and user settings ([#573](https://github.com/andymai/gridfinity-layout-tool/issues/573)) ([6ed6c13](https://github.com/andymai/gridfinity-layout-tool/commit/6ed6c13eb5c139644188afedc134269374058143))
- increase max bin dimensions from 8x8 to 16x16 ([#630](https://github.com/andymai/gridfinity-layout-tool/issues/630)) ([06b4a1a](https://github.com/andymai/gridfinity-layout-tool/commit/06b4a1ac55d9943c64ff6d9d5977c934c8715058))
- indexed mesh wire format ([#639](https://github.com/andymai/gridfinity-layout-tool/issues/639)) ([17de936](https://github.com/andymai/gridfinity-layout-tool/commit/17de9363f10b44ce9516ef2ea9739be867a1b780))
- **layers:** layer height UX overhaul ([#816](https://github.com/andymai/gridfinity-layout-tool/issues/816)) ([af597c0](https://github.com/andymai/gridfinity-layout-tool/commit/af597c088fbb0115ee1aa262481f4bb38d462374))
- **layers:** replace bin palette panel with compact popover toolbar ([#929](https://github.com/andymai/gridfinity-layout-tool/issues/929)) ([3a5b6c4](https://github.com/andymai/gridfinity-layout-tool/commit/3a5b6c4febe02f177e09c35748c15a617a2dd718))
- migrate library index from localStorage to IndexedDB ([#799](https://github.com/andymai/gridfinity-layout-tool/issues/799)) ([e1068bd](https://github.com/andymai/gridfinity-layout-tool/commit/e1068bda1f034e13e725b75e9b0dd346ca5f7696))
- optimize localStorage with key consolidation and IDB migration ([#806](https://github.com/andymai/gridfinity-layout-tool/issues/806)) ([41f954d](https://github.com/andymai/gridfinity-layout-tool/commit/41f954dcc22483fe56e2b2cbe575b9f5115cc70f))
- prefetch lazy-loaded chunks during browser idle time ([#553](https://github.com/andymai/gridfinity-layout-tool/issues/553)) ([fcf2790](https://github.com/andymai/gridfinity-layout-tool/commit/fcf279085bd877e8e1b265fc22dc4fd7c8869342))
- **print:** unify filament estimates with analytical volume model, add nozzle size setting ([#829](https://github.com/andymai/gridfinity-layout-tool/issues/829)) ([284548c](https://github.com/andymai/gridfinity-layout-tool/commit/284548ca6b529a5d40d6d1909a0eb05293cd79fd))
- remove delete bin drop zone ([#835](https://github.com/andymai/gridfinity-layout-tool/issues/835)) ([c6bcb69](https://github.com/andymai/gridfinity-layout-tool/commit/c6bcb6931077ba92140f565d39ac958a92a36991))
- remove expanded bin list modal feature ([bfa0c08](https://github.com/andymai/gridfinity-layout-tool/commit/bfa0c0859b8fbff573e7ec1f17d53e3c537b7f92))
- remove expanded bin list modal feature ([#626](https://github.com/andymai/gridfinity-layout-tool/issues/626)) ([1c1a321](https://github.com/andymai/gridfinity-layout-tool/commit/1c1a321158b543e40435c386407525a73f83f375))
- remove vercel speed insights ([#652](https://github.com/andymai/gridfinity-layout-tool/issues/652)) ([3a02938](https://github.com/andymai/gridfinity-layout-tool/commit/3a0293853dadaabfeb115169f4ad211ebbe2b5a6))
- **result:** add useResultToast hook with recovery hints ([#973](https://github.com/andymai/gridfinity-layout-tool/issues/973)) ([ef42261](https://github.com/andymai/gridfinity-layout-tool/commit/ef42261b383b24aff2d4793eae9900dad9d034d7))
- **seo:** dynamic meta tags + server-side bot OG injection ([#559](https://github.com/andymai/gridfinity-layout-tool/issues/559)) ([f765bdb](https://github.com/andymai/gridfinity-layout-tool/commit/f765bdb5f6e59b41472df350ebb8ec59a25b6cd1))
- **settings:** add Appearance tab with theme, accent, density, and grid controls ([#748](https://github.com/andymai/gridfinity-layout-tool/issues/748)) ([5cbce12](https://github.com/andymai/gridfinity-layout-tool/commit/5cbce12abd7917da9411ae6e760f7a02ee0f5450))
- shared ref-counted worker pool for parallel split operations ([#1015](https://github.com/andymai/gridfinity-layout-tool/issues/1015)) ([74683c2](https://github.com/andymai/gridfinity-layout-tool/commit/74683c2147226b1453d44c5f4e4786e85210a318))
- show disabled label tabs with explanation instead of hiding ([72b3779](https://github.com/andymai/gridfinity-layout-tool/commit/72b3779048b3da4cc7829111a71fd212e5ade6cb))
- smart snap placement for bins near collisions ([#832](https://github.com/andymai/gridfinity-layout-tool/issues/832)) ([7e4fdbb](https://github.com/andymai/gridfinity-layout-tool/commit/7e4fdbb5f641078e4a9477ad08366bf63bdf1b89))
- snapshot history with auto-save, restore, and IndexedDB recovery ([#797](https://github.com/andymai/gridfinity-layout-tool/issues/797)) ([f2bf4ec](https://github.com/andymai/gridfinity-layout-tool/commit/f2bf4ec0596682897403ab02b6082cd94829835a))
- split export for oversized bins in Bin Designer ([#582](https://github.com/andymai/gridfinity-layout-tool/issues/582)) ([0283639](https://github.com/andymai/gridfinity-layout-tool/commit/028363925ff3e93581a7e5eb3e7f9633ca3de0cc))
- **storage:** www → canonical domain storage migration ([#856](https://github.com/andymai/gridfinity-layout-tool/issues/856)) ([582f3e3](https://github.com/andymai/gridfinity-layout-tool/commit/582f3e309cc7c3ccf6ffdd4d34192ff066494412))
- **store:** add extracted selector hooks for cross-store derivations ([#970](https://github.com/andymai/gridfinity-layout-tool/issues/970)) ([735b39c](https://github.com/andymai/gridfinity-layout-tool/commit/735b39c8232fb4b430b4a12c572f6e7ba3d0150f))
- **toolswitcher:** shorten labels to Layout / Bins / Baseplate ([#942](https://github.com/andymai/gridfinity-layout-tool/issues/942)) ([2895f54](https://github.com/andymai/gridfinity-layout-tool/commit/2895f54d2cf05877e732ff18b4a4a4f026894ace))
- **ux:** communicate grid interaction failures and surface the stash to new users ([5cd6b46](https://github.com/andymai/gridfinity-layout-tool/commit/5cd6b465ecca9f498b3746a20fd4d957b01d2022))

### Bug Fixes

- 4 bugs found via systematic codebase audit (round 2) ([#767](https://github.com/andymai/gridfinity-layout-tool/issues/767)) ([6b538f3](https://github.com/andymai/gridfinity-layout-tool/commit/6b538f3ad4906c423495290037f33382a002ece1))
- 5 bugs found via systematic codebase audit with TDD ([#765](https://github.com/andymai/gridfinity-layout-tool/issues/765)) ([2458e69](https://github.com/andymai/gridfinity-layout-tool/commit/2458e69df0df642455439c9475c7e3587045a4a1))
- add volumetric overlap for split bin lip fuse to eliminate geometry artifacts ([#1039](https://github.com/andymai/gridfinity-layout-tool/issues/1039)) ([ffd6791](https://github.com/andymai/gridfinity-layout-tool/commit/ffd6791a3f284ab281135a3e71ac359502163bf3))
- adjust coverage thresholds to realistic achievable levels ([#648](https://github.com/andymai/gridfinity-layout-tool/issues/648)) ([49d0d13](https://github.com/andymai/gridfinity-layout-tool/commit/49d0d1318105142c6fd7f2b8805818fb0ab556b2))
- align Button, Input, Checkbox, Toast, Dialog sizing to match production ([#664](https://github.com/andymai/gridfinity-layout-tool/issues/664)) ([807b70c](https://github.com/andymai/gridfinity-layout-tool/commit/807b70ce91ae86d99fcc4a18994f7bd59400e78c))
- align design system sizing to match production components ([#662](https://github.com/andymai/gridfinity-layout-tool/issues/662)) ([a1aa1d5](https://github.com/andymai/gridfinity-layout-tool/commit/a1aa1d59e12d2864f330ed83ad47ec8dd24ca6d0))
- align Select, Stepper, Toast sizing to match production and add visual regression tests ([#666](https://github.com/andymai/gridfinity-layout-tool/issues/666)) ([2ceddbe](https://github.com/andymai/gridfinity-layout-tool/commit/2ceddbe712b2dd124d2f3e4c4df6e06313efb064))
- allow clicking export file name to edit it directly ([#632](https://github.com/andymai/gridfinity-layout-tool/issues/632)) ([4d99a1b](https://github.com/andymai/gridfinity-layout-tool/commit/4d99a1b16673337abd28b45535ddc314fc5d42c3))
- **analytics:** prevent Infinity binsPerMinute in ML confidence scoring ([#741](https://github.com/andymai/gridfinity-layout-tool/issues/741)) ([203d768](https://github.com/andymai/gridfinity-layout-tool/commit/203d7688fa26b624729ce35d978db059ce4da1f8))
- **api:** add missing allowOverwrite to report endpoint blob put ([#739](https://github.com/andymai/gridfinity-layout-tool/issues/739)) ([162b18e](https://github.com/andymai/gridfinity-layout-tool/commit/162b18e8e6d6e3fab4900fdb3e4f0c455b3232d0))
- **baseplate:** defer worker pool exposure until WASM init completes ([#922](https://github.com/andymai/gridfinity-layout-tool/issues/922)) ([2884057](https://github.com/andymai/gridfinity-layout-tool/commit/28840570d8fbffbf7c21c6e3e3e7f2084121677c))
- **baseplate:** pin fractional half-units to edge positions in split tiling ([#902](https://github.com/andymai/gridfinity-layout-tool/issues/902)) ([7af94ea](https://github.com/andymai/gridfinity-layout-tool/commit/7af94ea7be9094087b48d29cf2dcb3b6422ef3a8))
- bin designer UI fixes and remove JSON export from export modal ([#548](https://github.com/andymai/gridfinity-layout-tool/issues/548)) ([9bf5a89](https://github.com/andymai/gridfinity-layout-tool/commit/9bf5a8986f74dedf06198b610fc0aebc8a09dee4))
- **bin-designer:** enable scrolling in saved designs dialog with 9+ designs ([#790](https://github.com/andymai/gridfinity-layout-tool/issues/790)) ([c31fc6b](https://github.com/andymai/gridfinity-layout-tool/commit/c31fc6bc87ab13fd9e4541fe82ca09160b681b9b))
- **bin-designer:** enable scrolling in saved designs dialog with 9+ designs ([#792](https://github.com/andymai/gridfinity-layout-tool/issues/792)) ([872de41](https://github.com/andymai/gridfinity-layout-tool/commit/872de417d9712533f9743033d077bc5862289d6f))
- **bin-designer:** fix export dialog bugs and UX issues ([#850](https://github.com/andymai/gridfinity-layout-tool/issues/850)) ([9b1ba6b](https://github.com/andymai/gridfinity-layout-tool/commit/9b1ba6ba87ba3a29fd0cc32f40a9931b76b990d6))
- **bin-designer:** fix Open in Slicer 400 error and clean up test warnings ([#859](https://github.com/andymai/gridfinity-layout-tool/issues/859)) ([f0f4398](https://github.com/andymai/gridfinity-layout-tool/commit/f0f4398e68d7c1b846d7f470a7c36a92b1e339ea))
- **bin-designer:** fix Open in Slicer 403 by checking all Vercel URL env vars ([#854](https://github.com/andymai/gridfinity-layout-tool/issues/854)) ([13dea6a](https://github.com/andymai/gridfinity-layout-tool/commit/13dea6af95a7e7eeaa60bede353007032150742b))
- **bin-designer:** fix Open in Slicer firing download instead of opening app ([#852](https://github.com/andymai/gridfinity-layout-tool/issues/852)) ([9654a00](https://github.com/andymai/gridfinity-layout-tool/commit/9654a003c965bf82ab912bbb1b7f76e4c2fb4dd5))
- **bin-designer:** mobile UI fixes for touch targets, layout, and UX ([#774](https://github.com/andymai/gridfinity-layout-tool/issues/774)) ([19e8dfb](https://github.com/andymai/gridfinity-layout-tool/commit/19e8dfb805d7814c04d80f7b370a19f54e4d3d53))
- **bin-designer:** optimize 3D preview for mobile web ([#780](https://github.com/andymai/gridfinity-layout-tool/issues/780)) ([611f257](https://github.com/andymai/gridfinity-layout-tool/commit/611f2570074ae064571a94515047d7c3e0734ece))
- **bin-designer:** poll blob URL after upload to handle CDN propagation delay ([#870](https://github.com/andymai/gridfinity-layout-tool/issues/870)) ([f07bb3c](https://github.com/andymai/gridfinity-layout-tool/commit/f07bb3cd77ed1e976bb7b101d3add0209c4d46a6))
- **bin-designer:** preserve stacking lip wall in preview tessellation ([#782](https://github.com/andymai/gridfinity-layout-tool/issues/782)) ([c813a61](https://github.com/andymai/gridfinity-layout-tool/commit/c813a61c1e98c4d7174cd9b080433fe1b79d0980))
- **bin-designer:** use dimension-based tessellation with tight lip tolerance ([#787](https://github.com/andymai/gridfinity-layout-tool/issues/787)) ([54aab1a](https://github.com/andymai/gridfinity-layout-tool/commit/54aab1ab501a5eb2d8fcd73c1834b06fec59fcee))
- **bin-designer:** use Override in 3MF content types for slicer compatibility ([#868](https://github.com/andymai/gridfinity-layout-tool/issues/868)) ([4d69971](https://github.com/andymai/gridfinity-layout-tool/commit/4d699713eb25cf250c7a13ba712f5a1f49a83566))
- **bin-designer:** use scrollbar-thin style in saved designs dialog ([#794](https://github.com/andymai/gridfinity-layout-tool/issues/794)) ([f1b8551](https://github.com/andymai/gridfinity-layout-tool/commit/f1b85512e36322314ab33071f74d8a387cb8745e))
- **build:** export formatDimension from shared utils ([e0fa499](https://github.com/andymai/gridfinity-layout-tool/commit/e0fa499d946bcd8f9eb4d86edba6d4a32cc54178))
- **build:** resolve npm vulnerabilities and build warnings ([#608](https://github.com/andymai/gridfinity-layout-tool/issues/608)) ([e01c9b5](https://github.com/andymai/gridfinity-layout-tool/commit/e01c9b589699d4ae8aefbb9e162273ed0992f067))
- **categories:** widen color picker popup to prevent squished layout ([#756](https://github.com/andymai/gridfinity-layout-tool/issues/756)) ([e3faa80](https://github.com/andymai/gridfinity-layout-tool/commit/e3faa80e20c88fbe9b81758bb3dadb72789d24e6))
- **ci:** remove duplicate push trigger for release-please branch ([#917](https://github.com/andymai/gridfinity-layout-tool/issues/917)) ([3c3b250](https://github.com/andymai/gridfinity-layout-tool/commit/3c3b2509092a6aec4e37f5f923d713ece86296fd))
- **ci:** resolve post-merge ESLint errors in InitErrorFallback and report handler ([7c38671](https://github.com/andymai/gridfinity-layout-tool/commit/7c386710962da69d7073c7040a2de9d5f7767053))
- **ci:** skip Vercel preview builds for release-please branches ([#906](https://github.com/andymai/gridfinity-layout-tool/issues/906)) ([63919e5](https://github.com/andymai/gridfinity-layout-tool/commit/63919e5cdd21508b87044c3ced6e9fad6f04f2d4))
- **ci:** update PostHog source map upload inputs for v2 ([#772](https://github.com/andymai/gridfinity-layout-tool/issues/772)) ([aee03ee](https://github.com/andymai/gridfinity-layout-tool/commit/aee03eeadc22272004cdf8ae5baca74f922587ee))
- cls loading spinner, mobile resize, and vibrate guards ([#876](https://github.com/andymai/gridfinity-layout-tool/issues/876)) ([74074ba](https://github.com/andymai/gridfinity-layout-tool/commit/74074ba795fa878c2f4f6ce6b79cf00bf39437e2))
- **cls:** eliminate loading spinner CLS regression from IndexedDB migration ([#874](https://github.com/andymai/gridfinity-layout-tool/issues/874)) ([a4b2241](https://github.com/andymai/gridfinity-layout-tool/commit/a4b2241f1d72186d5c23d383dea5db496fad8876))
- code review cleanup - memory leaks and error handling ([#592](https://github.com/andymai/gridfinity-layout-tool/issues/592)) ([d9ecfd4](https://github.com/andymai/gridfinity-layout-tool/commit/d9ecfd4227f2ecc5fee2a70ce6e9e86bc82f4d66))
- correct half-lap clearance to 0.1mm per side and add depth relief ([#1031](https://github.com/andymai/gridfinity-layout-tool/issues/1031)) ([7b454c2](https://github.com/andymai/gridfinity-layout-tool/commit/7b454c2718e6ab7a9d8e823bf1100b8397a88a85))
- correct wall cutout sketch orientation and improve penetration depth ([410bccf](https://github.com/andymai/gridfinity-layout-tool/commit/410bccf8c8dbd34d9e868e216f672cbbfd5cfc58))
- correct Y-axis split connector prism positioning ([#1041](https://github.com/andymai/gridfinity-layout-tool/issues/1041)) ([db12346](https://github.com/andymai/gridfinity-layout-tool/commit/db123465905a7aa12bc538f4c8ecb8aa83bd8946))
- default cutout editor to rectangle tool on open ([#1045](https://github.com/andymai/gridfinity-layout-tool/issues/1045)) ([1a0d176](https://github.com/andymai/gridfinity-layout-tool/commit/1a0d17658900280379787d29641e7dcac4ead195))
- **deps:** resolve 5 high-severity Dependabot alerts via npm overrides ([#988](https://github.com/andymai/gridfinity-layout-tool/issues/988)) ([0b6e3a1](https://github.com/andymai/gridfinity-layout-tool/commit/0b6e3a121c43ef7bd99869eed7f1670f96624ea1))
- **deps:** scope minimatch overrides to preserve v3 API for eslint plugins ([#990](https://github.com/andymai/gridfinity-layout-tool/issues/990)) ([b9bb32c](https://github.com/andymai/gridfinity-layout-tool/commit/b9bb32c4bd9af3bf8c926a1f60bdbcadfd85ea59))
- **deps:** update brepjs to v2 and fix undici peer dependency ([89fd031](https://github.com/andymai/gridfinity-layout-tool/commit/89fd031541f32eacc1a0a55a9c7ee74f41078578))
- **deps:** upgrade brepjs 8.3.0→8.8.8 and brepjs-opencascade 0.7.2→0.8.2 ([#992](https://github.com/andymai/gridfinity-layout-tool/issues/992)) ([7f29e88](https://github.com/andymai/gridfinity-layout-tool/commit/7f29e880bd962c7b6701e864543c240eaaa742d5))
- **design-linking:** reconcile design→grid sync on navigation return ([#821](https://github.com/andymai/gridfinity-layout-tool/issues/821)) ([4405181](https://github.com/andymai/gridfinity-layout-tool/commit/440518123e7d0c5ffa3a5ada21f3f4fc6fc00e58))
- **design-linking:** sync inspector dimension changes to linked designs ([#814](https://github.com/andymai/gridfinity-layout-tool/issues/814)) ([9b94f53](https://github.com/andymai/gridfinity-layout-tool/commit/9b94f53146a8e0de7f41fdb1f3ef46c3b8c8a5f5))
- disable threaded WASM — Emscripten pthreads incompatible with Vite ([#1011](https://github.com/andymai/gridfinity-layout-tool/issues/1011)) ([9bc5d46](https://github.com/andymai/gridfinity-layout-tool/commit/9bc5d4691d531cf0da3c1faa5a5f7bf3bcc7ff6a))
- divider height stepper stuck after decreasing from auto ([36815f9](https://github.com/andymai/gridfinity-layout-tool/commit/36815f922bfff88e0e4250411b9ff5c928eaa717))
- **e2e:** update Playwright tests for current UI state ([#946](https://github.com/andymai/gridfinity-layout-tool/issues/946)) ([063131a](https://github.com/andymai/gridfinity-layout-tool/commit/063131a9099f8a53ccc3c334173f7c8176ad86e8))
- **feedback:** address review comments on sanitization and formatting ([#733](https://github.com/andymai/gridfinity-layout-tool/issues/733)) ([e35bf3c](https://github.com/andymai/gridfinity-layout-tool/commit/e35bf3c8451c6c3ae5ff745e188f4f1a03146e9d))
- floor tongue skipped at default wall thickness due to floating point ([3cfbe68](https://github.com/andymai/gridfinity-layout-tool/commit/3cfbe68eef946d3007a1bc356d740fdca4e03031))
- **generation:** add mainScriptUrlOrBlob for threaded WASM module resolution ([#604](https://github.com/andymai/gridfinity-layout-tool/issues/604)) ([cc29444](https://github.com/andymai/gridfinity-layout-tool/commit/cc294444ef52a795a982a6ae02f607a306a244a6))
- **generation:** address PR review feedback for slot export fix ([#927](https://github.com/andymai/gridfinity-layout-tool/issues/927)) ([2443223](https://github.com/andymai/gridfinity-layout-tool/commit/244322370ce6c58b8065c5d30e8a6eb87ceae4f4))
- **generation:** resolve non-manifold slot geometry on STL export ([#921](https://github.com/andymai/gridfinity-layout-tool/issues/921)) ([#923](https://github.com/andymai/gridfinity-layout-tool/issues/923)) ([4b328d6](https://github.com/andymai/gridfinity-layout-tool/commit/4b328d6017d3d7fb29760ee739dd8a851745344c))
- **grid-editor:** clamp fractional row/column coords to valid half-bin positions ([#737](https://github.com/andymai/gridfinity-layout-tool/issues/737)) ([f7fb02c](https://github.com/andymai/gridfinity-layout-tool/commit/f7fb02c43c479a196aef49c1ad250cc9b01756b1))
- handle legacy bin designer designs missing compartments field ([#650](https://github.com/andymai/gridfinity-layout-tool/issues/650)) ([392dacd](https://github.com/andymai/gridfinity-layout-tool/commit/392dacd8a32c8748334d9a9f5afd22bf7680c738))
- hide SEO fallback content flash on page load ([#714](https://github.com/andymai/gridfinity-layout-tool/issues/714)) ([b278ded](https://github.com/andymai/gridfinity-layout-tool/commit/b278ded69e84ebec1d455c15a8b102c6509c63c9))
- honeycomb wall pattern for 3u bins ([#595](https://github.com/andymai/gridfinity-layout-tool/issues/595)) ([0c80a95](https://github.com/andymai/gridfinity-layout-tool/commit/0c80a958f62922d886059c0bbeeb35f4fcfc8aae))
- **i18n:** eliminate CLS from fullscreen loading spinner on initial render ([#915](https://github.com/andymai/gridfinity-layout-tool/issues/915)) ([3adfbe1](https://github.com/andymai/gridfinity-layout-tool/commit/3adfbe1273e22cf86fd4be6eb471315992c692c2))
- **icons:** eliminate transparent corners in favicon and PWA icons ([#840](https://github.com/andymai/gridfinity-layout-tool/issues/840)) ([3c7c03c](https://github.com/andymai/gridfinity-layout-tool/commit/3c7c03cfb371a2f7009fe003acb62563de3d42da))
- inset focus rings, pattern registry fallback, and honeycomb icon ([#616](https://github.com/andymai/gridfinity-layout-tool/issues/616)) ([01bcd00](https://github.com/andymai/gridfinity-layout-tool/commit/01bcd0049799c16d613c0e7e04901f43f75f9b13))
- **lint:** resolve all 10 ESLint no-unnecessary-condition warnings ([#761](https://github.com/andymai/gridfinity-layout-tool/issues/761)) ([7b831f3](https://github.com/andymai/gridfinity-layout-tool/commit/7b831f3002c1fd4fbb8b4fa5e63db42e2607d16f))
- make half-lap connectors work with stacking lip ([#1034](https://github.com/andymai/gridfinity-layout-tool/issues/1034)) ([2ead738](https://github.com/andymai/gridfinity-layout-tool/commit/2ead7386c86484dbf68d909a803aa5c3ff09f0e8))
- make split connector booleans robust for threaded OCCT builds ([#1023](https://github.com/andymai/gridfinity-layout-tool/issues/1023)) ([58e9810](https://github.com/andymai/gridfinity-layout-tool/commit/58e98106b1f21fe5022b52aefcb56cfd3b16267f))
- **mobile:** improve touch grid usability and polish mobile UX ([3066246](https://github.com/andymai/gridfinity-layout-tool/commit/3066246a58bb19d1dac29e38de2e48ee640d0969))
- **mobile:** make settings modal responsive on mobile viewports ([#904](https://github.com/andymai/gridfinity-layout-tool/issues/904)) ([a5f3466](https://github.com/andymai/gridfinity-layout-tool/commit/a5f3466c07bb54400e2ea88e8002350898a9ee2e))
- **mobile:** use portrait-oriented default drawer size on mobile ([#878](https://github.com/andymai/gridfinity-layout-tool/issues/878)) ([94b0313](https://github.com/andymai/gridfinity-layout-tool/commit/94b031391d3da1fd079bc0300528b4fc92bea126))
- move baseplate export button next to tool switcher for discoverability ([#1043](https://github.com/andymai/gridfinity-layout-tool/issues/1043)) ([4d7d216](https://github.com/andymai/gridfinity-layout-tool/commit/4d7d216f0baa6324dfc28ee8c7ce15c0943f39eb))
- overhaul split bin generation chain ([#1027](https://github.com/andymai/gridfinity-layout-tool/issues/1027)) ([270f768](https://github.com/andymai/gridfinity-layout-tool/commit/270f76843b2cd94bd8ea9b1c436156e62e25e9b9))
- pass gridUnitMm and categories to mobile TSV export ([6d86076](https://github.com/andymai/gridfinity-layout-tool/commit/6d86076a26ce58bc42cd7b4b33cd6c11caa68baa))
- patch undici security vulnerabilities in @vercel/node ([#598](https://github.com/andymai/gridfinity-layout-tool/issues/598)) ([f254646](https://github.com/andymai/gridfinity-layout-tool/commit/f2546466675e6b36fae3eb334b7a80be13033055))
- polyfill Symbol.dispose for brepjs compatibility with older browsers ([#996](https://github.com/andymai/gridfinity-layout-tool/issues/996)) ([bac311d](https://github.com/andymai/gridfinity-layout-tool/commit/bac311ddd8c29071497b33b44d5311b8a8993589))
- prevent floating inspector panel jitter during slider interaction ([#689](https://github.com/andymai/gridfinity-layout-tool/issues/689)) ([6d7d711](https://github.com/andymai/gridfinity-layout-tool/commit/6d7d7111f799471736b4a43b68eaf6833ea02a15))
- prevent interior controls from being overwritten by event bubbling ([#698](https://github.com/andymai/gridfinity-layout-tool/issues/698)) ([d3b3e81](https://github.com/andymai/gridfinity-layout-tool/commit/d3b3e81aeef327d6e8977e495c949bd3ff1df58e))
- prevent WASM memory access crashes from degenerate geometry ([#703](https://github.com/andymai/gridfinity-layout-tool/issues/703)) ([0e93d1e](https://github.com/andymai/gridfinity-layout-tool/commit/0e93d1ef1150feec935c9927c5ad3f9442d2139f))
- **print-export:** fix multiple bugs and i18n issues in print modal ([#827](https://github.com/andymai/gridfinity-layout-tool/issues/827)) ([89117a1](https://github.com/andymai/gridfinity-layout-tool/commit/89117a1bcd4960612b65ae82b898c46974a485fa))
- re-enable threaded WASM for OpenCascade ([#1013](https://github.com/andymai/gridfinity-layout-tool/issues/1013)) ([b855ab0](https://github.com/andymai/gridfinity-layout-tool/commit/b855ab0d328235359daf7405a56eb4fcdb467048))
- remove stacking lip from split bin interior cut faces ([#1017](https://github.com/andymai/gridfinity-layout-tool/issues/1017)) ([f9661c4](https://github.com/andymai/gridfinity-layout-tool/commit/f9661c422ac0936a71afc75374433f8d7d8aeea5))
- render split bin pieces in both assembled and exploded modes ([#1021](https://github.com/andymai/gridfinity-layout-tool/issues/1021)) ([bd1dd8a](https://github.com/andymai/gridfinity-layout-tool/commit/bd1dd8ac50b536d537a5be61a8d8f8fb4c37f23f))
- reset floating inspector position lock on hide/selection change ([#691](https://github.com/andymai/gridfinity-layout-tool/issues/691)) ([da46a36](https://github.com/andymai/gridfinity-layout-tool/commit/da46a36fdb6c15dfe7f62a9e06f103c694eb39a4))
- resolve all test failures after ESLint lint fix PR ([#695](https://github.com/andymai/gridfinity-layout-tool/issues/695)) ([#696](https://github.com/andymai/gridfinity-layout-tool/issues/696)) ([524994a](https://github.com/andymai/gridfinity-layout-tool/commit/524994a6f36a907f2439b63505493e476631e650))
- resolve ESLint errors and add missing tests ([#563](https://github.com/andymai/gridfinity-layout-tool/issues/563)) ([485f776](https://github.com/andymai/gridfinity-layout-tool/commit/485f776c0e2cd4ffc7ae20189e8d51c9c267f472))
- resolve pinched scoop at merged cutout junctions ([#681](https://github.com/andymai/gridfinity-layout-tool/issues/681)) ([792fbf3](https://github.com/andymai/gridfinity-layout-tool/commit/792fbf3a229eb4ce73b40e6ab61356536ffd4a3f))
- resolve pthread worker script path for threaded WASM ([#1009](https://github.com/andymai/gridfinity-layout-tool/issues/1009)) ([3cb854f](https://github.com/andymai/gridfinity-layout-tool/commit/3cb854fc763d04c82e61441c883a4ae4e770b62f))
- resolve TypeScript errors in Vercel API build ([#808](https://github.com/andymai/gridfinity-layout-tool/issues/808)) ([1a39d8b](https://github.com/andymai/gridfinity-layout-tool/commit/1a39d8b6649063eccb73b6af131c01f048062c29))
- restore locateFile override for WASM loading in ES module workers ([#994](https://github.com/andymai/gridfinity-layout-tool/issues/994)) ([f07ef47](https://github.com/andymai/gridfinity-layout-tool/commit/f07ef471204c36125c9b9e743f5fd632cfa61d63))
- retry WASM worker init on failure and fix preload cache mismatch ([#1007](https://github.com/andymai/gridfinity-layout-tool/issues/1007)) ([1619038](https://github.com/andymai/gridfinity-layout-tool/commit/1619038123a9196fd85e65da3efc75945140462a))
- **security:** address 8 security audit findings (H-1 through L-4) ([#888](https://github.com/andymai/gridfinity-layout-tool/issues/888)) ([1599490](https://github.com/andymai/gridfinity-layout-tool/commit/1599490056d3dfbf7c4c7a4709566cd93e717d07))
- **seo:** shorten meta descriptions to 100-130 characters ([#556](https://github.com/andymai/gridfinity-layout-tool/issues/556)) ([8cba243](https://github.com/andymai/gridfinity-layout-tool/commit/8cba2432429538042cb7822a82431db57f970033))
- **settings:** remove grid visuals settings and use defaults ([#753](https://github.com/andymai/gridfinity-layout-tool/issues/753)) ([ad1108c](https://github.com/andymai/gridfinity-layout-tool/commit/ad1108ce426b4bc5364f4a78913f9169a6f9a55a))
- **settings:** stabilize modal height and add mobile fullscreen ([#751](https://github.com/andymai/gridfinity-layout-tool/issues/751)) ([221a463](https://github.com/andymai/gridfinity-layout-tool/commit/221a4634db52207face06f76073217b1555f6e73))
- shorten divider length to prevent bowing and align lip with gridfinity spec ([e55dc1c](https://github.com/andymai/gridfinity-layout-tool/commit/e55dc1c4666c5e4b0dd3da2cf0a7c612cd6bbba5))
- shorten divider length to prevent bowing, align lip with gridfinity spec ([#569](https://github.com/andymai/gridfinity-layout-tool/issues/569)) ([002d1c5](https://github.com/andymai/gridfinity-layout-tool/commit/002d1c5dd563d5a4ba1b1f47d7dfdadf8590e936))
- **slicer:** use correct `file=` parameter in protocol handler URLs ([#872](https://github.com/andymai/gridfinity-layout-tool/issues/872)) ([87e5118](https://github.com/andymai/gridfinity-layout-tool/commit/87e51187a4ce16d9319ed7566b130e024a15d2ec))
- snap staging drag to nearest valid position to prevent flickering ([#719](https://github.com/andymai/gridfinity-layout-tool/issues/719)) ([5bb4bb0](https://github.com/andymai/gridfinity-layout-tool/commit/5bb4bb0df8afc164b514b8ccc3628e8ea8d8d0df))
- start wall slot cuts at floor surface, not socket interface ([d006f59](https://github.com/andymai/gridfinity-layout-tool/commit/d006f59c8a1ec28c66e397a2f851987040110bff))
- stash rotate button clipping and move-to-grid context menu ([#837](https://github.com/andymai/gridfinity-layout-tool/issues/837)) ([f14cc84](https://github.com/andymai/gridfinity-layout-tool/commit/f14cc841d4a579d46e12b8be6776ea1185fe2e79))
- **storage:** fix www→canonical migration library merge and edge cases ([#860](https://github.com/andymai/gridfinity-layout-tool/issues/860)) ([a391b6c](https://github.com/andymai/gridfinity-layout-tool/commit/a391b6cc3d06ae69a7d4d7165a784c71bdbb9c6b))
- **storage:** make clearAllData async to prevent IndexedDB reload race ([#889](https://github.com/andymai/gridfinity-layout-tool/issues/889)) ([c4cf9c9](https://github.com/andymai/gridfinity-layout-tool/commit/c4cf9c929f392401ff1429a487615214fca48b3f))
- **storage:** salvage layouts with bin collisions instead of rejecting ([#819](https://github.com/andymai/gridfinity-layout-tool/issues/819)) ([fb65d19](https://github.com/andymai/gridfinity-layout-tool/commit/fb65d19ab417512a373e18e2a656f12dd2805886))
- **sw:** exclude wwwMigration chunk from service worker precache ([#866](https://github.com/andymai/gridfinity-layout-tool/issues/866)) ([7081a81](https://github.com/andymai/gridfinity-layout-tool/commit/7081a81060e8e8058265c71fc1219d35089cd246))
- **types:** accept nullable activeLayoutId in resolveLayout ([#746](https://github.com/andymai/gridfinity-layout-tool/issues/746)) ([a6e462b](https://github.com/andymai/gridfinity-layout-tool/commit/a6e462be5ecec75f3ae4f35fe45d3d3cf94735d4))
- update tests for post-merge API changes ([1e0debc](https://github.com/andymai/gridfinity-layout-tool/commit/1e0debc6988f7850dc2978afee35cb6881b1a65a))
- use configurable clearance for half-lap wall joints and add wall tab protrusion tests ([da8fd9c](https://github.com/andymai/gridfinity-layout-tool/commit/da8fd9c779735c1094550c3149eeb8b43dc4d9b3))
- **validation:** reject zero/negative dimensions in type guards ([#743](https://github.com/andymai/gridfinity-layout-tool/issues/743)) ([7124558](https://github.com/andymai/gridfinity-layout-tool/commit/7124558dd8a1e3f5cbb9a5288b9d2f340a9781dc))
- widen onRemediate prop type to accept sync callbacks ([#637](https://github.com/andymai/gridfinity-layout-tool/issues/637)) ([df0ece3](https://github.com/andymai/gridfinity-layout-tool/commit/df0ece38a421326c5515ce67c2314f424a754d29))
- widen return types to include LayoutLibraryLimitError ([#770](https://github.com/andymai/gridfinity-layout-tool/issues/770)) ([063c570](https://github.com/andymai/gridfinity-layout-tool/commit/063c5700b9839a8cc81d17e365382b5ef5c1ad7a))
- **www-migration:** fix empty-layout bug and add canonical IDB integrity verification ([#862](https://github.com/andymai/gridfinity-layout-tool/issues/862)) ([fa72d5c](https://github.com/andymai/gridfinity-layout-tool/commit/fa72d5c95bdad9933e0cadd390fe2cebc1f48cc3))
- **www-migration:** handle blank iframe onload before bridge navigates ([#864](https://github.com/andymai/gridfinity-layout-tool/issues/864)) ([98ff871](https://github.com/andymai/gridfinity-layout-tool/commit/98ff871989fca2ae2f10dfbc0a3bbe281ef4e4cb))

### Performance

- **baseplate:** add intermediate slab-with-pockets cache and increase cache sizes ([#910](https://github.com/andymai/gridfinity-layout-tool/issues/910)) ([026deb9](https://github.com/andymai/gridfinity-layout-tool/commit/026deb92a0e62113f6ae79abb154e891a984361a))
- **baseplate:** add worker pool for parallel split piece generation ([#911](https://github.com/andymai/gridfinity-layout-tool/issues/911)) ([c625f46](https://github.com/andymai/gridfinity-layout-tool/commit/c625f468d303d3d826cfea14cf709ae3128d2036))
- **baseplate:** batch all CSG boolean operations into single passes ([#908](https://github.com/andymai/gridfinity-layout-tool/issues/908)) ([0ca8dca](https://github.com/andymai/gridfinity-layout-tool/commit/0ca8dca1ec12891f9010a7e461e13eedde1ad61e))
- **baseplate:** optimize tessellation with adaptive tolerance and skip edge mesh ([#912](https://github.com/andymai/gridfinity-layout-tool/issues/912)) ([20ca5fc](https://github.com/andymai/gridfinity-layout-tool/commit/20ca5fccda82692baf26ffa6b121f9446e66a5b6))
- cache assembled shell (base + box + lip) across generation calls ([#581](https://github.com/andymai/gridfinity-layout-tool/issues/581)) ([966d6b2](https://github.com/andymai/gridfinity-layout-tool/commit/966d6b2cb9f6aec0465ae604f5c11271d0bc0e5b))
- cache intermediate shapes across generation calls ([#580](https://github.com/andymai/gridfinity-layout-tool/issues/580)) ([ac6bdfb](https://github.com/andymai/gridfinity-layout-tool/commit/ac6bdfb52df256ff6a34aff42e130f1b2069e276))
- optimize 3D preview rendering and grid computations ([#612](https://github.com/andymai/gridfinity-layout-tool/issues/612)) ([f1c0e63](https://github.com/andymai/gridfinity-layout-tool/commit/f1c0e63dd7d10e644283b094a8af915d08d0c4ea))
- optimize bin designer generation pipeline ([#686](https://github.com/andymai/gridfinity-layout-tool/issues/686)) ([fc3bfb8](https://github.com/andymai/gridfinity-layout-tool/commit/fc3bfb85513e640cac9117d339e1e5c4e093afe1))
- reduce main bundle size by 27% via lazy loading ([#817](https://github.com/andymai/gridfinity-layout-tool/issues/817)) ([5c0696b](https://github.com/andymai/gridfinity-layout-tool/commit/5c0696b68786872fb5214db948759d65588e22b9))
- **tests:** eliminate redundant cleanup, real-timer sleeps, and unnecessary overhead ([#884](https://github.com/andymai/gridfinity-layout-tool/issues/884)) ([fc5a19d](https://github.com/andymai/gridfinity-layout-tool/commit/fc5a19dea820cd33b086b1eef2ea351ececde698))
- use brepjs composeTransforms for wall pattern generation ([#702](https://github.com/andymai/gridfinity-layout-tool/issues/702)) ([dbaa95c](https://github.com/andymai/gridfinity-layout-tool/commit/dbaa95c7a0be75c6cfcfb2150551648b2f7eacf6))

## [4.1.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.0.4...gridfinity-layout-tool-v4.1.0) (2026-03-04)

### Features

- add flip horizontal/vertical to cutout editor ([#1047](https://github.com/andymai/gridfinity-layout-tool/issues/1047)) ([70a35f3](https://github.com/andymai/gridfinity-layout-tool/commit/70a35f359c9eef5a1303a8ea64aa6d8358ddb9f7))

### Bug Fixes

- default cutout editor to rectangle tool on open ([#1045](https://github.com/andymai/gridfinity-layout-tool/issues/1045)) ([1a0d176](https://github.com/andymai/gridfinity-layout-tool/commit/1a0d17658900280379787d29641e7dcac4ead195))

## [4.0.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.0.3...gridfinity-layout-tool-v4.0.4) (2026-03-04)

### Bug Fixes

- move baseplate export button next to tool switcher for discoverability ([#1043](https://github.com/andymai/gridfinity-layout-tool/issues/1043)) ([4d7d216](https://github.com/andymai/gridfinity-layout-tool/commit/4d7d216f0baa6324dfc28ee8c7ce15c0943f39eb))

## [4.0.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.0.2...gridfinity-layout-tool-v4.0.3) (2026-03-04)

### Bug Fixes

- correct Y-axis split connector prism positioning ([#1041](https://github.com/andymai/gridfinity-layout-tool/issues/1041)) ([db12346](https://github.com/andymai/gridfinity-layout-tool/commit/db123465905a7aa12bc538f4c8ecb8aa83bd8946))

## [4.0.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.0.1...gridfinity-layout-tool-v4.0.2) (2026-03-04)

### Bug Fixes

- add volumetric overlap for split bin lip fuse to eliminate geometry artifacts ([#1039](https://github.com/andymai/gridfinity-layout-tool/issues/1039)) ([ffd6791](https://github.com/andymai/gridfinity-layout-tool/commit/ffd6791a3f284ab281135a3e71ac359502163bf3))

## [4.0.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v4.0.0...gridfinity-layout-tool-v4.0.1) (2026-03-04)

### Bug Fixes

- use configurable clearance for half-lap wall joints and add wall tab protrusion tests ([da8fd9c](https://github.com/andymai/gridfinity-layout-tool/commit/da8fd9c779735c1094550c3149eeb8b43dc4d9b3))

## [4.0.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.54.2...gridfinity-layout-tool-v4.0.0) (2026-03-04)

### ⚠ BREAKING CHANGES

- topOffset is now a global setting in cutoutConfig, not per-cutout

### Features

- add AbortSignal cancellation for mid-operation generation abort ([#640](https://github.com/andymai/gridfinity-layout-tool/issues/640)) ([ac1cb55](https://github.com/andymai/gridfinity-layout-tool/commit/ac1cb550102caf3855985848a286fa7f40e0f242))
- add alignment connectors to split bin exports ([#1004](https://github.com/andymai/gridfinity-layout-tool/issues/1004)) ([c1361b2](https://github.com/andymai/gridfinity-layout-tool/commit/c1361b2af466613bbfa1ffb98813ec39468e36c7))
- add branded ID types for compile-time type safety ([7918752](https://github.com/andymai/gridfinity-layout-tool/commit/791875291220fefb0301caa6ab953a8356dc0dcf))
- add bulk export/import for all layouts ([#802](https://github.com/andymai/gridfinity-layout-tool/issues/802)) ([a6c5bc7](https://github.com/andymai/gridfinity-layout-tool/commit/a6c5bc75aeed22e68fba71751bf9982c2f085afc))
- add constraint resolution engine for bin designer ([#693](https://github.com/andymai/gridfinity-layout-tool/issues/693)) ([053273e](https://github.com/andymai/gridfinity-layout-tool/commit/053273e59fc27ef4a93737bd7073447d49fcf1d0))
- add design system with CVA-based component architecture ([#618](https://github.com/andymai/gridfinity-layout-tool/issues/618)) ([91ae9a3](https://github.com/andymai/gridfinity-layout-tool/commit/91ae9a3c2619dab3bf178686eefbb43772e66668))
- add face origin provenance pipeline (brepjs 8.3.0) ([#763](https://github.com/andymai/gridfinity-layout-tool/issues/763)) ([7fbc59a](https://github.com/andymai/gridfinity-layout-tool/commit/7fbc59ad171446dcbfa41e4f36b7091786a58fb5))
- add feedback UI with GitHub Issue creation ([#722](https://github.com/andymai/gridfinity-layout-tool/issues/722)) ([707580d](https://github.com/andymai/gridfinity-layout-tool/commit/707580d0f748adc2d1f81d6cc4ceaec89cd7a6a4))
- add flat floor (no socket) base option to bin designer ([#621](https://github.com/andymai/gridfinity-layout-tool/issues/621)) ([f3bdaa6](https://github.com/andymai/gridfinity-layout-tool/commit/f3bdaa6e80d5e4a4ef3640109e4a31e7f8add50e))
- add half sockets option for bins ([#659](https://github.com/andymai/gridfinity-layout-tool/issues/659)) ([1973458](https://github.com/andymai/gridfinity-layout-tool/commit/19734585b9e6e12f46a0d97b09da83ad3f3ca105))
- add half-lap wall connectors for thin walls (&lt; 1.4mm) ([#1029](https://github.com/andymai/gridfinity-layout-tool/issues/1029)) ([c98410f](https://github.com/andymai/gridfinity-layout-tool/commit/c98410f4107fe1bb7b546518191554584161ac17))
- add honeycomb wall cutouts to bin designer ([#589](https://github.com/andymai/gridfinity-layout-tool/issues/589)) ([b5fe8a2](https://github.com/andymai/gridfinity-layout-tool/commit/b5fe8a2a2144eb60e3716b080c9c3759b6ec23c6))
- add i18n untranslated values check and translate ~1,200 locale strings ([#571](https://github.com/andymai/gridfinity-layout-tool/issues/571)) ([78407b4](https://github.com/andymai/gridfinity-layout-tool/commit/78407b4de0ff9eaef4b55d97c67369891b20f2bb))
- add multi-format export (STL / STEP / 3MF) to bin designer ([#683](https://github.com/andymai/gridfinity-layout-tool/issues/683)) ([7f62eae](https://github.com/andymai/gridfinity-layout-tool/commit/7f62eae34f85311bc6f84955b4020344e6596c16))
- add pen tool for freeform path cutouts ([#685](https://github.com/andymai/gridfinity-layout-tool/issues/685)) ([ca16505](https://github.com/andymai/gridfinity-layout-tool/commit/ca165058dc21634cad4e1358388f2500be97020f))
- add ruler measurement tool to cutout editor ([#706](https://github.com/andymai/gridfinity-layout-tool/issues/706)) ([31e9d0d](https://github.com/andymai/gridfinity-layout-tool/commit/31e9d0d9bef8c4da04c70f4c8688409416fea559))
- add scoop and funnel wall cutout shapes ([523439e](https://github.com/andymai/gridfinity-layout-tool/commit/523439e651483dba11153a326ec167e25b7c0196))
- add shape cutouts for solid bins in bin designer ([#629](https://github.com/andymai/gridfinity-layout-tool/issues/629)) ([f5fb107](https://github.com/andymai/gridfinity-layout-tool/commit/f5fb107a0f9a8e888f6dee004dfe8b5bd1c378f2))
- add solid parameter to BaseConfig for future cutouts support ([#624](https://github.com/andymai/gridfinity-layout-tool/issues/624)) ([9a9ecad](https://github.com/andymai/gridfinity-layout-tool/commit/9a9ecade822cf58ff8087c93898bc2b89a02d77a))
- add Storage dashboard tab in Settings ([#801](https://github.com/andymai/gridfinity-layout-tool/issues/801)) ([60447b7](https://github.com/andymai/gridfinity-layout-tool/commit/60447b7d5382b76d35165645842102a6df66c112))
- add unused i18n key detection script ([#541](https://github.com/andymai/gridfinity-layout-tool/issues/541)) ([94a706b](https://github.com/andymai/gridfinity-layout-tool/commit/94a706ba74e6a55610297c37e7a78349dad7fe92))
- add wall cutout feature to bin designer ([cdd1fe0](https://github.com/andymai/gridfinity-layout-tool/commit/cdd1fe05d629ce48e8b859610d2af0f0d14e36ec))
- add wall cutout feature to bin designer ([#707](https://github.com/andymai/gridfinity-layout-tool/issues/707)) ([8675067](https://github.com/andymai/gridfinity-layout-tool/commit/86750678196951e561d02a4d615c49fccc727ae0))
- always show ToolSwitcher in baseplate generator header ([#1019](https://github.com/andymai/gridfinity-layout-tool/issues/1019)) ([8e6f0e8](https://github.com/andymai/gridfinity-layout-tool/commit/8e6f0e894632cc9ab5e9c8fcf1bb30d134d08082))
- **analytics:** replace Vercel heartbeat with rich PostHog heartbeat ([#886](https://github.com/andymai/gridfinity-layout-tool/issues/886)) ([ec2070f](https://github.com/andymai/gridfinity-layout-tool/commit/ec2070f8dcbc49c88bca9764eed918dcace53739))
- **api:** add hourly cron to clean up expired slicer-temp blobs ([#848](https://github.com/andymai/gridfinity-layout-tool/issues/848)) ([4bac1f8](https://github.com/andymai/gridfinity-layout-tool/commit/4bac1f86a3c1c10eb4524b6d20e6d9af3cd4c294))
- auto-clean localStorage layout backups ([#800](https://github.com/andymai/gridfinity-layout-tool/issues/800)) ([6391445](https://github.com/andymai/gridfinity-layout-tool/commit/6391445e4d37feea3aa1be6a72cdbfc749e4ed58))
- auto-enable half-bin mode on fractional grid input ([#634](https://github.com/andymai/gridfinity-layout-tool/issues/634)) ([908cc5b](https://github.com/andymai/gridfinity-layout-tool/commit/908cc5bee1649ebb9f6f86769c158808284b58ac))
- **baseplate:** 3D preview visual polish ([#939](https://github.com/andymai/gridfinity-layout-tool/issues/939)) ([7860d29](https://github.com/andymai/gridfinity-layout-tool/commit/7860d297c333b6164fd72b1778b2648b9ef8285b))
- **baseplate:** add custom grid size with "Synced with layout" toggle ([#918](https://github.com/andymai/gridfinity-layout-tool/issues/918)) ([fa18138](https://github.com/andymai/gridfinity-layout-tool/commit/fa181380a560f59b0226b425702fc13c75e48972))
- **baseplate:** add dovetail connectors for split baseplate pieces ([#900](https://github.com/andymai/gridfinity-layout-tool/issues/900)) ([0e36ab9](https://github.com/andymai/gridfinity-layout-tool/commit/0e36ab9850cb77de24c6c4a665890af1f1b7f657))
- **baseplate:** add edge lines, improve tessellation, and polish 3D preview ([#925](https://github.com/andymai/gridfinity-layout-tool/issues/925)) ([985d314](https://github.com/andymai/gridfinity-layout-tool/commit/985d3146e9bcdd86e9dad032df1c374629df0264))
- **baseplate:** add magnet holes and direct mesh generator ([#896](https://github.com/andymai/gridfinity-layout-tool/issues/896)) ([d7804c4](https://github.com/andymai/gridfinity-layout-tool/commit/d7804c48bfc1bd454439b568f94cba0ce60027ee))
- **baseplate:** add standalone baseplate generator ([#892](https://github.com/andymai/gridfinity-layout-tool/issues/892)) ([94c8f49](https://github.com/andymai/gridfinity-layout-tool/commit/94c8f49d5492c3b05c33c51e1430d1ee8f66eb5e))
- **baseplate:** graduate generator and add SEO landing page ([#937](https://github.com/andymai/gridfinity-layout-tool/issues/937)) ([7a54033](https://github.com/andymai/gridfinity-layout-tool/commit/7a5403395f3d3ec281c884b81a621a51f1759771))
- **baseplate:** improve panel hierarchy, loading UX, and section transitions ([#944](https://github.com/andymai/gridfinity-layout-tool/issues/944)) ([4262810](https://github.com/andymai/gridfinity-layout-tool/commit/426281021610e285f7a092e9e5676a3a6f8ef2e1))
- **baseplate:** replace greedy 1D split with optimal 2D tiling ([#898](https://github.com/andymai/gridfinity-layout-tool/issues/898)) ([a18622c](https://github.com/andymai/gridfinity-layout-tool/commit/a18622c868e183aeb9211532a231d5bbde4eef27))
- **baseplate:** shared ExportDialog with parallel export and slicer integration ([#932](https://github.com/andymai/gridfinity-layout-tool/issues/932)) ([2a8dfe1](https://github.com/andymai/gridfinity-layout-tool/commit/2a8dfe1daec3f2d780e9ce30f5e1c4f90212ad0d))
- **baseplate:** spatial padding schematic for edge padding section ([#935](https://github.com/andymai/gridfinity-layout-tool/issues/935)) ([994fcac](https://github.com/andymai/gridfinity-layout-tool/commit/994fcac178791a6d2c5c6ab2e01b02b152fbd554))
- **bin-designer:** add Open in Slicer deep-link export ([#846](https://github.com/andymai/gridfinity-layout-tool/issues/846)) ([39d70df](https://github.com/andymai/gridfinity-layout-tool/commit/39d70df3ca6e33b5e7684389e3bba8763f8bd08f))
- **bin-designer:** auto-enable half-bin mode when fractional dimension is typed ([#893](https://github.com/andymai/gridfinity-layout-tool/issues/893)) ([d26a4bc](https://github.com/andymai/gridfinity-layout-tool/commit/d26a4bcc4ef822e6943370e872c535c715dcf2c3))
- **bin-designer:** cutout editor UX polish ([#964](https://github.com/andymai/gridfinity-layout-tool/issues/964)) ([8abacea](https://github.com/andymai/gridfinity-layout-tool/commit/8abacea39c0b32c7ca2123fd8e7391165cd00279))
- **bin-designer:** improve cutout editor onboarding and discoverability ([#962](https://github.com/andymai/gridfinity-layout-tool/issues/962)) ([fb059c7](https://github.com/andymai/gridfinity-layout-tool/commit/fb059c77e50e4812f33a3a13680edc8123455531))
- **bin-designer:** pattern registry architecture and dropdown UI ([#614](https://github.com/andymai/gridfinity-layout-tool/issues/614)) ([d68158b](https://github.com/andymai/gridfinity-layout-tool/commit/d68158b1f37aed1e858418f0fa9ac5ae6b7e11e5))
- branded ID types for compile-time type safety ([#567](https://github.com/andymai/gridfinity-layout-tool/issues/567)) ([cee698c](https://github.com/andymai/gridfinity-layout-tool/commit/cee698ca3ba0e6020b6c2e6d64f0e3b879a3932f))
- **design-linking:** auto-sync linked bin design dimensions ([#812](https://github.com/andymai/gridfinity-layout-tool/issues/812)) ([e31a86c](https://github.com/andymai/gridfinity-layout-tool/commit/e31a86c826c85aa87253ad034199d7f424090104))
- **export:** make 3MF the default export format ([#966](https://github.com/andymai/gridfinity-layout-tool/issues/966)) ([a4bc7af](https://github.com/andymai/gridfinity-layout-tool/commit/a4bc7af9fe15e46b8e226ab4cac49b0a747e18a1))
- **feedback:** llm-enriched issue creation with priority and duplicate detection ([#731](https://github.com/andymai/gridfinity-layout-tool/issues/731)) ([cd4ea84](https://github.com/andymai/gridfinity-layout-tool/commit/cd4ea847ec07988a59d57b991b6aa9b484317301))
- finger scoop with stacking lip alignment ([#668](https://github.com/andymai/gridfinity-layout-tool/issues/668)) ([cf4cdcc](https://github.com/andymai/gridfinity-layout-tool/commit/cf4cdcc5ae8010546862a9ef53e7d4ad2f18da43))
- **generation:** add magnet support for half-unit bins and baseplates ([#920](https://github.com/andymai/gridfinity-layout-tool/issues/920)) ([f4081a0](https://github.com/andymai/gridfinity-layout-tool/commit/f4081a0fbb7557133ba4d6b926bb6ec09df953c8))
- **generation:** add multi-threaded WASM support for OpenCascade ([#600](https://github.com/andymai/gridfinity-layout-tool/issues/600)) ([0a3487b](https://github.com/andymai/gridfinity-layout-tool/commit/0a3487bb9acbd65a7967c164b78041a368780354))
- **generation:** indexedDB WASM module caching + shared pool compilation ([#950](https://github.com/andymai/gridfinity-layout-tool/issues/950)) ([980f8ae](https://github.com/andymai/gridfinity-layout-tool/commit/980f8ae36ed3e9c764c3ec73de0a1009c9784fee))
- **generation:** rotate honeycomb hex cutouts to pointy-top orientation ([#606](https://github.com/andymai/gridfinity-layout-tool/issues/606)) ([de4a067](https://github.com/andymai/gridfinity-layout-tool/commit/de4a067183884f9ab1a8df674759668d660fa740))
- **generation:** shared BridgeManager with WASM preloading ([#948](https://github.com/andymai/gridfinity-layout-tool/issues/948)) ([9b0d0bb](https://github.com/andymai/gridfinity-layout-tool/commit/9b0d0bbe571050f2297348a7f11c9879054d21e4))
- **generation:** upgrade to brepjs 4.0.3 with minification-safe isShape3D ([7b540d8](https://github.com/andymai/gridfinity-layout-tool/commit/7b540d8389a5aee713596ddd1fcd12b4da199572))
- **i18n:** consolidate redundant keys and remove 152 orphaned translations ([#843](https://github.com/andymai/gridfinity-layout-tool/issues/843)) ([aec5e9a](https://github.com/andymai/gridfinity-layout-tool/commit/aec5e9a949b1c97ace78a0a5cf1aa2081fa5c071))
- **i18n:** localize bin designer loading messages ([#551](https://github.com/andymai/gridfinity-layout-tool/issues/551)) ([83364ea](https://github.com/andymai/gridfinity-layout-tool/commit/83364ea05e860b7e4f9a3636295e73fd9b2cba88))
- improve auto scoop radius with height-aware formula and resolved display ([#671](https://github.com/andymai/gridfinity-layout-tool/issues/671)) ([7ba7847](https://github.com/andymai/gridfinity-layout-tool/commit/7ba78477bfc60d099c0bcfacd77ac241e51fa887))
- improve divider export with descriptive filenames ([fd78b59](https://github.com/andymai/gridfinity-layout-tool/commit/fd78b5931edc64e8b3ac1790b12b72a5db1399df))
- improve print time/filament estimates with enhanced volume calc and user settings ([#573](https://github.com/andymai/gridfinity-layout-tool/issues/573)) ([6ed6c13](https://github.com/andymai/gridfinity-layout-tool/commit/6ed6c13eb5c139644188afedc134269374058143))
- increase max bin dimensions from 8x8 to 16x16 ([#630](https://github.com/andymai/gridfinity-layout-tool/issues/630)) ([06b4a1a](https://github.com/andymai/gridfinity-layout-tool/commit/06b4a1ac55d9943c64ff6d9d5977c934c8715058))
- indexed mesh wire format ([#639](https://github.com/andymai/gridfinity-layout-tool/issues/639)) ([17de936](https://github.com/andymai/gridfinity-layout-tool/commit/17de9363f10b44ce9516ef2ea9739be867a1b780))
- **layers:** layer height UX overhaul ([#816](https://github.com/andymai/gridfinity-layout-tool/issues/816)) ([af597c0](https://github.com/andymai/gridfinity-layout-tool/commit/af597c088fbb0115ee1aa262481f4bb38d462374))
- **layers:** replace bin palette panel with compact popover toolbar ([#929](https://github.com/andymai/gridfinity-layout-tool/issues/929)) ([3a5b6c4](https://github.com/andymai/gridfinity-layout-tool/commit/3a5b6c4febe02f177e09c35748c15a617a2dd718))
- migrate library index from localStorage to IndexedDB ([#799](https://github.com/andymai/gridfinity-layout-tool/issues/799)) ([e1068bd](https://github.com/andymai/gridfinity-layout-tool/commit/e1068bda1f034e13e725b75e9b0dd346ca5f7696))
- optimize localStorage with key consolidation and IDB migration ([#806](https://github.com/andymai/gridfinity-layout-tool/issues/806)) ([41f954d](https://github.com/andymai/gridfinity-layout-tool/commit/41f954dcc22483fe56e2b2cbe575b9f5115cc70f))
- prefetch lazy-loaded chunks during browser idle time ([#553](https://github.com/andymai/gridfinity-layout-tool/issues/553)) ([fcf2790](https://github.com/andymai/gridfinity-layout-tool/commit/fcf279085bd877e8e1b265fc22dc4fd7c8869342))
- **print:** unify filament estimates with analytical volume model, add nozzle size setting ([#829](https://github.com/andymai/gridfinity-layout-tool/issues/829)) ([284548c](https://github.com/andymai/gridfinity-layout-tool/commit/284548ca6b529a5d40d6d1909a0eb05293cd79fd))
- remove delete bin drop zone ([#835](https://github.com/andymai/gridfinity-layout-tool/issues/835)) ([c6bcb69](https://github.com/andymai/gridfinity-layout-tool/commit/c6bcb6931077ba92140f565d39ac958a92a36991))
- remove expanded bin list modal feature ([bfa0c08](https://github.com/andymai/gridfinity-layout-tool/commit/bfa0c0859b8fbff573e7ec1f17d53e3c537b7f92))
- remove expanded bin list modal feature ([#626](https://github.com/andymai/gridfinity-layout-tool/issues/626)) ([1c1a321](https://github.com/andymai/gridfinity-layout-tool/commit/1c1a321158b543e40435c386407525a73f83f375))
- remove vercel speed insights ([#652](https://github.com/andymai/gridfinity-layout-tool/issues/652)) ([3a02938](https://github.com/andymai/gridfinity-layout-tool/commit/3a0293853dadaabfeb115169f4ad211ebbe2b5a6))
- **result:** add useResultToast hook with recovery hints ([#973](https://github.com/andymai/gridfinity-layout-tool/issues/973)) ([ef42261](https://github.com/andymai/gridfinity-layout-tool/commit/ef42261b383b24aff2d4793eae9900dad9d034d7))
- **seo:** dynamic meta tags + server-side bot OG injection ([#559](https://github.com/andymai/gridfinity-layout-tool/issues/559)) ([f765bdb](https://github.com/andymai/gridfinity-layout-tool/commit/f765bdb5f6e59b41472df350ebb8ec59a25b6cd1))
- **settings:** add Appearance tab with theme, accent, density, and grid controls ([#748](https://github.com/andymai/gridfinity-layout-tool/issues/748)) ([5cbce12](https://github.com/andymai/gridfinity-layout-tool/commit/5cbce12abd7917da9411ae6e760f7a02ee0f5450))
- shared ref-counted worker pool for parallel split operations ([#1015](https://github.com/andymai/gridfinity-layout-tool/issues/1015)) ([74683c2](https://github.com/andymai/gridfinity-layout-tool/commit/74683c2147226b1453d44c5f4e4786e85210a318))
- show disabled label tabs with explanation instead of hiding ([72b3779](https://github.com/andymai/gridfinity-layout-tool/commit/72b3779048b3da4cc7829111a71fd212e5ade6cb))
- slotted bin style with removable dividers and reference preview ([52fa740](https://github.com/andymai/gridfinity-layout-tool/commit/52fa740c708817c0a8116810835032daa7bd36be))
- smart snap placement for bins near collisions ([#832](https://github.com/andymai/gridfinity-layout-tool/issues/832)) ([7e4fdbb](https://github.com/andymai/gridfinity-layout-tool/commit/7e4fdbb5f641078e4a9477ad08366bf63bdf1b89))
- snapshot history with auto-save, restore, and IndexedDB recovery ([#797](https://github.com/andymai/gridfinity-layout-tool/issues/797)) ([f2bf4ec](https://github.com/andymai/gridfinity-layout-tool/commit/f2bf4ec0596682897403ab02b6082cd94829835a))
- split export for oversized bins in Bin Designer ([#582](https://github.com/andymai/gridfinity-layout-tool/issues/582)) ([0283639](https://github.com/andymai/gridfinity-layout-tool/commit/028363925ff3e93581a7e5eb3e7f9633ca3de0cc))
- **storage:** www → canonical domain storage migration ([#856](https://github.com/andymai/gridfinity-layout-tool/issues/856)) ([582f3e3](https://github.com/andymai/gridfinity-layout-tool/commit/582f3e309cc7c3ccf6ffdd4d34192ff066494412))
- **store:** add extracted selector hooks for cross-store derivations ([#970](https://github.com/andymai/gridfinity-layout-tool/issues/970)) ([735b39c](https://github.com/andymai/gridfinity-layout-tool/commit/735b39c8232fb4b430b4a12c572f6e7ba3d0150f))
- **toolswitcher:** shorten labels to Layout / Bins / Baseplate ([#942](https://github.com/andymai/gridfinity-layout-tool/issues/942)) ([2895f54](https://github.com/andymai/gridfinity-layout-tool/commit/2895f54d2cf05877e732ff18b4a4a4f026894ace))
- **ux:** communicate grid interaction failures and surface the stash to new users ([5cd6b46](https://github.com/andymai/gridfinity-layout-tool/commit/5cd6b465ecca9f498b3746a20fd4d957b01d2022))

### Bug Fixes

- 4 bugs found via systematic codebase audit (round 2) ([#767](https://github.com/andymai/gridfinity-layout-tool/issues/767)) ([6b538f3](https://github.com/andymai/gridfinity-layout-tool/commit/6b538f3ad4906c423495290037f33382a002ece1))
- 5 bugs found via systematic codebase audit with TDD ([#765](https://github.com/andymai/gridfinity-layout-tool/issues/765)) ([2458e69](https://github.com/andymai/gridfinity-layout-tool/commit/2458e69df0df642455439c9475c7e3587045a4a1))
- add explicit permissions to release workflow ([#544](https://github.com/andymai/gridfinity-layout-tool/issues/544)) ([b62ed09](https://github.com/andymai/gridfinity-layout-tool/commit/b62ed0911f232520619056f0fec7d6a9e8470b00))
- address PR review comments ([ef7e21b](https://github.com/andymai/gridfinity-layout-tool/commit/ef7e21b288d863559085f70e7aa08f64c58911e2))
- adjust coverage thresholds to realistic achievable levels ([#648](https://github.com/andymai/gridfinity-layout-tool/issues/648)) ([49d0d13](https://github.com/andymai/gridfinity-layout-tool/commit/49d0d1318105142c6fd7f2b8805818fb0ab556b2))
- align Button, Input, Checkbox, Toast, Dialog sizing to match production ([#664](https://github.com/andymai/gridfinity-layout-tool/issues/664)) ([807b70c](https://github.com/andymai/gridfinity-layout-tool/commit/807b70ce91ae86d99fcc4a18994f7bd59400e78c))
- align design system sizing to match production components ([#662](https://github.com/andymai/gridfinity-layout-tool/issues/662)) ([a1aa1d5](https://github.com/andymai/gridfinity-layout-tool/commit/a1aa1d59e12d2864f330ed83ad47ec8dd24ca6d0))
- align Select, Stepper, Toast sizing to match production and add visual regression tests ([#666](https://github.com/andymai/gridfinity-layout-tool/issues/666)) ([2ceddbe](https://github.com/andymai/gridfinity-layout-tool/commit/2ceddbe712b2dd124d2f3e4c4df6e06313efb064))
- allow clicking export file name to edit it directly ([#632](https://github.com/andymai/gridfinity-layout-tool/issues/632)) ([4d99a1b](https://github.com/andymai/gridfinity-layout-tool/commit/4d99a1b16673337abd28b45535ddc314fc5d42c3))
- **analytics:** prevent Infinity binsPerMinute in ML confidence scoring ([#741](https://github.com/andymai/gridfinity-layout-tool/issues/741)) ([203d768](https://github.com/andymai/gridfinity-layout-tool/commit/203d7688fa26b624729ce35d978db059ce4da1f8))
- **api:** add missing allowOverwrite to report endpoint blob put ([#739](https://github.com/andymai/gridfinity-layout-tool/issues/739)) ([162b18e](https://github.com/andymai/gridfinity-layout-tool/commit/162b18e8e6d6e3fab4900fdb3e4f0c455b3232d0))
- **baseplate:** defer worker pool exposure until WASM init completes ([#922](https://github.com/andymai/gridfinity-layout-tool/issues/922)) ([2884057](https://github.com/andymai/gridfinity-layout-tool/commit/28840570d8fbffbf7c21c6e3e3e7f2084121677c))
- **baseplate:** pin fractional half-units to edge positions in split tiling ([#902](https://github.com/andymai/gridfinity-layout-tool/issues/902)) ([7af94ea](https://github.com/andymai/gridfinity-layout-tool/commit/7af94ea7be9094087b48d29cf2dcb3b6422ef3a8))
- bin designer UI fixes and remove JSON export from export modal ([#548](https://github.com/andymai/gridfinity-layout-tool/issues/548)) ([9bf5a89](https://github.com/andymai/gridfinity-layout-tool/commit/9bf5a8986f74dedf06198b610fc0aebc8a09dee4))
- **bin-designer:** enable scrolling in saved designs dialog with 9+ designs ([#790](https://github.com/andymai/gridfinity-layout-tool/issues/790)) ([c31fc6b](https://github.com/andymai/gridfinity-layout-tool/commit/c31fc6bc87ab13fd9e4541fe82ca09160b681b9b))
- **bin-designer:** enable scrolling in saved designs dialog with 9+ designs ([#792](https://github.com/andymai/gridfinity-layout-tool/issues/792)) ([872de41](https://github.com/andymai/gridfinity-layout-tool/commit/872de417d9712533f9743033d077bc5862289d6f))
- **bin-designer:** fix export dialog bugs and UX issues ([#850](https://github.com/andymai/gridfinity-layout-tool/issues/850)) ([9b1ba6b](https://github.com/andymai/gridfinity-layout-tool/commit/9b1ba6ba87ba3a29fd0cc32f40a9931b76b990d6))
- **bin-designer:** fix Open in Slicer 400 error and clean up test warnings ([#859](https://github.com/andymai/gridfinity-layout-tool/issues/859)) ([f0f4398](https://github.com/andymai/gridfinity-layout-tool/commit/f0f4398e68d7c1b846d7f470a7c36a92b1e339ea))
- **bin-designer:** fix Open in Slicer 403 by checking all Vercel URL env vars ([#854](https://github.com/andymai/gridfinity-layout-tool/issues/854)) ([13dea6a](https://github.com/andymai/gridfinity-layout-tool/commit/13dea6af95a7e7eeaa60bede353007032150742b))
- **bin-designer:** fix Open in Slicer firing download instead of opening app ([#852](https://github.com/andymai/gridfinity-layout-tool/issues/852)) ([9654a00](https://github.com/andymai/gridfinity-layout-tool/commit/9654a003c965bf82ab912bbb1b7f76e4c2fb4dd5))
- **bin-designer:** mobile UI fixes for touch targets, layout, and UX ([#774](https://github.com/andymai/gridfinity-layout-tool/issues/774)) ([19e8dfb](https://github.com/andymai/gridfinity-layout-tool/commit/19e8dfb805d7814c04d80f7b370a19f54e4d3d53))
- **bin-designer:** optimize 3D preview for mobile web ([#780](https://github.com/andymai/gridfinity-layout-tool/issues/780)) ([611f257](https://github.com/andymai/gridfinity-layout-tool/commit/611f2570074ae064571a94515047d7c3e0734ece))
- **bin-designer:** poll blob URL after upload to handle CDN propagation delay ([#870](https://github.com/andymai/gridfinity-layout-tool/issues/870)) ([f07bb3c](https://github.com/andymai/gridfinity-layout-tool/commit/f07bb3cd77ed1e976bb7b101d3add0209c4d46a6))
- **bin-designer:** preserve stacking lip wall in preview tessellation ([#782](https://github.com/andymai/gridfinity-layout-tool/issues/782)) ([c813a61](https://github.com/andymai/gridfinity-layout-tool/commit/c813a61c1e98c4d7174cd9b080433fe1b79d0980))
- **bin-designer:** use dimension-based tessellation with tight lip tolerance ([#787](https://github.com/andymai/gridfinity-layout-tool/issues/787)) ([54aab1a](https://github.com/andymai/gridfinity-layout-tool/commit/54aab1ab501a5eb2d8fcd73c1834b06fec59fcee))
- **bin-designer:** use Override in 3MF content types for slicer compatibility ([#868](https://github.com/andymai/gridfinity-layout-tool/issues/868)) ([4d69971](https://github.com/andymai/gridfinity-layout-tool/commit/4d699713eb25cf250c7a13ba712f5a1f49a83566))
- **bin-designer:** use scrollbar-thin style in saved designs dialog ([#794](https://github.com/andymai/gridfinity-layout-tool/issues/794)) ([f1b8551](https://github.com/andymai/gridfinity-layout-tool/commit/f1b85512e36322314ab33071f74d8a387cb8745e))
- **build:** export formatDimension from shared utils ([e0fa499](https://github.com/andymai/gridfinity-layout-tool/commit/e0fa499d946bcd8f9eb4d86edba6d4a32cc54178))
- **build:** resolve npm vulnerabilities and build warnings ([#608](https://github.com/andymai/gridfinity-layout-tool/issues/608)) ([e01c9b5](https://github.com/andymai/gridfinity-layout-tool/commit/e01c9b589699d4ae8aefbb9e162273ed0992f067))
- **categories:** widen color picker popup to prevent squished layout ([#756](https://github.com/andymai/gridfinity-layout-tool/issues/756)) ([e3faa80](https://github.com/andymai/gridfinity-layout-tool/commit/e3faa80e20c88fbe9b81758bb3dadb72789d24e6))
- **ci:** remove duplicate push trigger for release-please branch ([#917](https://github.com/andymai/gridfinity-layout-tool/issues/917)) ([3c3b250](https://github.com/andymai/gridfinity-layout-tool/commit/3c3b2509092a6aec4e37f5f923d713ece86296fd))
- **ci:** resolve post-merge ESLint errors in InitErrorFallback and report handler ([7c38671](https://github.com/andymai/gridfinity-layout-tool/commit/7c386710962da69d7073c7040a2de9d5f7767053))
- **ci:** skip Vercel preview builds for release-please branches ([#906](https://github.com/andymai/gridfinity-layout-tool/issues/906)) ([63919e5](https://github.com/andymai/gridfinity-layout-tool/commit/63919e5cdd21508b87044c3ced6e9fad6f04f2d4))
- **ci:** update PostHog source map upload inputs for v2 ([#772](https://github.com/andymai/gridfinity-layout-tool/issues/772)) ([aee03ee](https://github.com/andymai/gridfinity-layout-tool/commit/aee03eeadc22272004cdf8ae5baca74f922587ee))
- cls loading spinner, mobile resize, and vibrate guards ([#876](https://github.com/andymai/gridfinity-layout-tool/issues/876)) ([74074ba](https://github.com/andymai/gridfinity-layout-tool/commit/74074ba795fa878c2f4f6ce6b79cf00bf39437e2))
- **cls:** eliminate loading spinner CLS regression from IndexedDB migration ([#874](https://github.com/andymai/gridfinity-layout-tool/issues/874)) ([a4b2241](https://github.com/andymai/gridfinity-layout-tool/commit/a4b2241f1d72186d5c23d383dea5db496fad8876))
- code review cleanup - memory leaks and error handling ([#592](https://github.com/andymai/gridfinity-layout-tool/issues/592)) ([d9ecfd4](https://github.com/andymai/gridfinity-layout-tool/commit/d9ecfd4227f2ecc5fee2a70ce6e9e86bc82f4d66))
- correct half-lap clearance to 0.1mm per side and add depth relief ([#1031](https://github.com/andymai/gridfinity-layout-tool/issues/1031)) ([7b454c2](https://github.com/andymai/gridfinity-layout-tool/commit/7b454c2718e6ab7a9d8e823bf1100b8397a88a85))
- correct wall cutout sketch orientation and improve penetration depth ([410bccf](https://github.com/andymai/gridfinity-layout-tool/commit/410bccf8c8dbd34d9e868e216f672cbbfd5cfc58))
- **deps:** resolve 5 high-severity Dependabot alerts via npm overrides ([#988](https://github.com/andymai/gridfinity-layout-tool/issues/988)) ([0b6e3a1](https://github.com/andymai/gridfinity-layout-tool/commit/0b6e3a121c43ef7bd99869eed7f1670f96624ea1))
- **deps:** scope minimatch overrides to preserve v3 API for eslint plugins ([#990](https://github.com/andymai/gridfinity-layout-tool/issues/990)) ([b9bb32c](https://github.com/andymai/gridfinity-layout-tool/commit/b9bb32c4bd9af3bf8c926a1f60bdbcadfd85ea59))
- **deps:** update brepjs to v2 and fix undici peer dependency ([89fd031](https://github.com/andymai/gridfinity-layout-tool/commit/89fd031541f32eacc1a0a55a9c7ee74f41078578))
- **deps:** upgrade brepjs 8.3.0→8.8.8 and brepjs-opencascade 0.7.2→0.8.2 ([#992](https://github.com/andymai/gridfinity-layout-tool/issues/992)) ([7f29e88](https://github.com/andymai/gridfinity-layout-tool/commit/7f29e880bd962c7b6701e864543c240eaaa742d5))
- **design-linking:** reconcile design→grid sync on navigation return ([#821](https://github.com/andymai/gridfinity-layout-tool/issues/821)) ([4405181](https://github.com/andymai/gridfinity-layout-tool/commit/440518123e7d0c5ffa3a5ada21f3f4fc6fc00e58))
- **design-linking:** sync inspector dimension changes to linked designs ([#814](https://github.com/andymai/gridfinity-layout-tool/issues/814)) ([9b94f53](https://github.com/andymai/gridfinity-layout-tool/commit/9b94f53146a8e0de7f41fdb1f3ef46c3b8c8a5f5))
- disable threaded WASM — Emscripten pthreads incompatible with Vite ([#1011](https://github.com/andymai/gridfinity-layout-tool/issues/1011)) ([9bc5d46](https://github.com/andymai/gridfinity-layout-tool/commit/9bc5d4691d531cf0da3c1faa5a5f7bf3bcc7ff6a))
- divider height stepper stuck after decreasing from auto ([36815f9](https://github.com/andymai/gridfinity-layout-tool/commit/36815f922bfff88e0e4250411b9ff5c928eaa717))
- **e2e:** update Playwright tests for current UI state ([#946](https://github.com/andymai/gridfinity-layout-tool/issues/946)) ([063131a](https://github.com/andymai/gridfinity-layout-tool/commit/063131a9099f8a53ccc3c334173f7c8176ad86e8))
- **feedback:** address review comments on sanitization and formatting ([#733](https://github.com/andymai/gridfinity-layout-tool/issues/733)) ([e35bf3c](https://github.com/andymai/gridfinity-layout-tool/commit/e35bf3c8451c6c3ae5ff745e188f4f1a03146e9d))
- floor tongue skipped at default wall thickness due to floating point ([3cfbe68](https://github.com/andymai/gridfinity-layout-tool/commit/3cfbe68eef946d3007a1bc356d740fdca4e03031))
- **generation:** add mainScriptUrlOrBlob for threaded WASM module resolution ([#604](https://github.com/andymai/gridfinity-layout-tool/issues/604)) ([cc29444](https://github.com/andymai/gridfinity-layout-tool/commit/cc294444ef52a795a982a6ae02f607a306a244a6))
- **generation:** address PR review feedback for slot export fix ([#927](https://github.com/andymai/gridfinity-layout-tool/issues/927)) ([2443223](https://github.com/andymai/gridfinity-layout-tool/commit/244322370ce6c58b8065c5d30e8a6eb87ceae4f4))
- **generation:** resolve non-manifold slot geometry on STL export ([#921](https://github.com/andymai/gridfinity-layout-tool/issues/921)) ([#923](https://github.com/andymai/gridfinity-layout-tool/issues/923)) ([4b328d6](https://github.com/andymai/gridfinity-layout-tool/commit/4b328d6017d3d7fb29760ee739dd8a851745344c))
- **grid-editor:** clamp fractional row/column coords to valid half-bin positions ([#737](https://github.com/andymai/gridfinity-layout-tool/issues/737)) ([f7fb02c](https://github.com/andymai/gridfinity-layout-tool/commit/f7fb02c43c479a196aef49c1ad250cc9b01756b1))
- handle legacy bin designer designs missing compartments field ([#650](https://github.com/andymai/gridfinity-layout-tool/issues/650)) ([392dacd](https://github.com/andymai/gridfinity-layout-tool/commit/392dacd8a32c8748334d9a9f5afd22bf7680c738))
- hide SEO fallback content flash on page load ([#714](https://github.com/andymai/gridfinity-layout-tool/issues/714)) ([b278ded](https://github.com/andymai/gridfinity-layout-tool/commit/b278ded69e84ebec1d455c15a8b102c6509c63c9))
- honeycomb wall pattern for 3u bins ([#595](https://github.com/andymai/gridfinity-layout-tool/issues/595)) ([0c80a95](https://github.com/andymai/gridfinity-layout-tool/commit/0c80a958f62922d886059c0bbeeb35f4fcfc8aae))
- **i18n:** eliminate CLS from fullscreen loading spinner on initial render ([#915](https://github.com/andymai/gridfinity-layout-tool/issues/915)) ([3adfbe1](https://github.com/andymai/gridfinity-layout-tool/commit/3adfbe1273e22cf86fd4be6eb471315992c692c2))
- **icons:** eliminate transparent corners in favicon and PWA icons ([#840](https://github.com/andymai/gridfinity-layout-tool/issues/840)) ([3c7c03c](https://github.com/andymai/gridfinity-layout-tool/commit/3c7c03cfb371a2f7009fe003acb62563de3d42da))
- inset focus rings, pattern registry fallback, and honeycomb icon ([#616](https://github.com/andymai/gridfinity-layout-tool/issues/616)) ([01bcd00](https://github.com/andymai/gridfinity-layout-tool/commit/01bcd0049799c16d613c0e7e04901f43f75f9b13))
- **lint:** resolve all 10 ESLint no-unnecessary-condition warnings ([#761](https://github.com/andymai/gridfinity-layout-tool/issues/761)) ([7b831f3](https://github.com/andymai/gridfinity-layout-tool/commit/7b831f3002c1fd4fbb8b4fa5e63db42e2607d16f))
- make direction toggle compact and inline ([2f4cc14](https://github.com/andymai/gridfinity-layout-tool/commit/2f4cc14c245f54067ee0b2e643e56cb3e69467f2))
- make half-lap connectors work with stacking lip ([#1034](https://github.com/andymai/gridfinity-layout-tool/issues/1034)) ([2ead738](https://github.com/andymai/gridfinity-layout-tool/commit/2ead7386c86484dbf68d909a803aa5c3ff09f0e8))
- make split connector booleans robust for threaded OCCT builds ([#1023](https://github.com/andymai/gridfinity-layout-tool/issues/1023)) ([58e9810](https://github.com/andymai/gridfinity-layout-tool/commit/58e98106b1f21fe5022b52aefcb56cfd3b16267f))
- **mobile:** improve touch grid usability and polish mobile UX ([3066246](https://github.com/andymai/gridfinity-layout-tool/commit/3066246a58bb19d1dac29e38de2e48ee640d0969))
- **mobile:** make settings modal responsive on mobile viewports ([#904](https://github.com/andymai/gridfinity-layout-tool/issues/904)) ([a5f3466](https://github.com/andymai/gridfinity-layout-tool/commit/a5f3466c07bb54400e2ea88e8002350898a9ee2e))
- **mobile:** use portrait-oriented default drawer size on mobile ([#878](https://github.com/andymai/gridfinity-layout-tool/issues/878)) ([94b0313](https://github.com/andymai/gridfinity-layout-tool/commit/94b031391d3da1fd079bc0300528b4fc92bea126))
- orient divider STL flat for FDM printing ([7cfb643](https://github.com/andymai/gridfinity-layout-tool/commit/7cfb643f8a44475eb48aa6aad2050096d62fad6b))
- overhaul split bin generation chain ([#1027](https://github.com/andymai/gridfinity-layout-tool/issues/1027)) ([270f768](https://github.com/andymai/gridfinity-layout-tool/commit/270f76843b2cd94bd8ea9b1c436156e62e25e9b9))
- pass gridUnitMm and categories to mobile TSV export ([6d86076](https://github.com/andymai/gridfinity-layout-tool/commit/6d86076a26ce58bc42cd7b4b33cd6c11caa68baa))
- patch undici security vulnerabilities in @vercel/node ([#598](https://github.com/andymai/gridfinity-layout-tool/issues/598)) ([f254646](https://github.com/andymai/gridfinity-layout-tool/commit/f2546466675e6b36fae3eb334b7a80be13033055))
- polyfill Symbol.dispose for brepjs compatibility with older browsers ([#996](https://github.com/andymai/gridfinity-layout-tool/issues/996)) ([bac311d](https://github.com/andymai/gridfinity-layout-tool/commit/bac311ddd8c29071497b33b44d5311b8a8993589))
- prevent floating inspector panel jitter during slider interaction ([#689](https://github.com/andymai/gridfinity-layout-tool/issues/689)) ([6d7d711](https://github.com/andymai/gridfinity-layout-tool/commit/6d7d7111f799471736b4a43b68eaf6833ea02a15))
- prevent interior controls from being overwritten by event bubbling ([#698](https://github.com/andymai/gridfinity-layout-tool/issues/698)) ([d3b3e81](https://github.com/andymai/gridfinity-layout-tool/commit/d3b3e81aeef327d6e8977e495c949bd3ff1df58e))
- prevent WASM memory access crashes from degenerate geometry ([#703](https://github.com/andymai/gridfinity-layout-tool/issues/703)) ([0e93d1e](https://github.com/andymai/gridfinity-layout-tool/commit/0e93d1ef1150feec935c9927c5ad3f9442d2139f))
- **print-export:** fix multiple bugs and i18n issues in print modal ([#827](https://github.com/andymai/gridfinity-layout-tool/issues/827)) ([89117a1](https://github.com/andymai/gridfinity-layout-tool/commit/89117a1bcd4960612b65ae82b898c46974a485fa))
- re-enable threaded WASM for OpenCascade ([#1013](https://github.com/andymai/gridfinity-layout-tool/issues/1013)) ([b855ab0](https://github.com/andymai/gridfinity-layout-tool/commit/b855ab0d328235359daf7405a56eb4fcdb467048))
- remove stacking lip from split bin interior cut faces ([#1017](https://github.com/andymai/gridfinity-layout-tool/issues/1017)) ([f9661c4](https://github.com/andymai/gridfinity-layout-tool/commit/f9661c422ac0936a71afc75374433f8d7d8aeea5))
- rename slot spacing to compartment width for clarity ([1cf2b3b](https://github.com/andymai/gridfinity-layout-tool/commit/1cf2b3b328cb9b014b776682b1d2149b95913178))
- render split bin pieces in both assembled and exploded modes ([#1021](https://github.com/andymai/gridfinity-layout-tool/issues/1021)) ([bd1dd8a](https://github.com/andymai/gridfinity-layout-tool/commit/bd1dd8ac50b536d537a5be61a8d8f8fb4c37f23f))
- reset floating inspector position lock on hide/selection change ([#691](https://github.com/andymai/gridfinity-layout-tool/issues/691)) ([da46a36](https://github.com/andymai/gridfinity-layout-tool/commit/da46a36fdb6c15dfe7f62a9e06f103c694eb39a4))
- resolve all test failures after ESLint lint fix PR ([#695](https://github.com/andymai/gridfinity-layout-tool/issues/695)) ([#696](https://github.com/andymai/gridfinity-layout-tool/issues/696)) ([524994a](https://github.com/andymai/gridfinity-layout-tool/commit/524994a6f36a907f2439b63505493e476631e650))
- resolve ESLint errors and add missing tests ([#563](https://github.com/andymai/gridfinity-layout-tool/issues/563)) ([485f776](https://github.com/andymai/gridfinity-layout-tool/commit/485f776c0e2cd4ffc7ae20189e8d51c9c267f472))
- resolve pinched scoop at merged cutout junctions ([#681](https://github.com/andymai/gridfinity-layout-tool/issues/681)) ([792fbf3](https://github.com/andymai/gridfinity-layout-tool/commit/792fbf3a229eb4ce73b40e6ab61356536ffd4a3f))
- resolve pthread worker script path for threaded WASM ([#1009](https://github.com/andymai/gridfinity-layout-tool/issues/1009)) ([3cb854f](https://github.com/andymai/gridfinity-layout-tool/commit/3cb854fc763d04c82e61441c883a4ae4e770b62f))
- resolve TypeScript errors in Vercel API build ([#808](https://github.com/andymai/gridfinity-layout-tool/issues/808)) ([1a39d8b](https://github.com/andymai/gridfinity-layout-tool/commit/1a39d8b6649063eccb73b6af131c01f048062c29))
- restore locateFile override for WASM loading in ES module workers ([#994](https://github.com/andymai/gridfinity-layout-tool/issues/994)) ([f07ef47](https://github.com/andymai/gridfinity-layout-tool/commit/f07ef471204c36125c9b9e743f5fd632cfa61d63))
- retry WASM worker init on failure and fix preload cache mismatch ([#1007](https://github.com/andymai/gridfinity-layout-tool/issues/1007)) ([1619038](https://github.com/andymai/gridfinity-layout-tool/commit/1619038123a9196fd85e65da3efc75945140462a))
- **security:** address 8 security audit findings (H-1 through L-4) ([#888](https://github.com/andymai/gridfinity-layout-tool/issues/888)) ([1599490](https://github.com/andymai/gridfinity-layout-tool/commit/1599490056d3dfbf7c4c7a4709566cd93e717d07))
- **seo:** shorten meta descriptions to 100-130 characters ([#556](https://github.com/andymai/gridfinity-layout-tool/issues/556)) ([8cba243](https://github.com/andymai/gridfinity-layout-tool/commit/8cba2432429538042cb7822a82431db57f970033))
- **settings:** remove grid visuals settings and use defaults ([#753](https://github.com/andymai/gridfinity-layout-tool/issues/753)) ([ad1108c](https://github.com/andymai/gridfinity-layout-tool/commit/ad1108ce426b4bc5364f4a78913f9169a6f9a55a))
- **settings:** stabilize modal height and add mobile fullscreen ([#751](https://github.com/andymai/gridfinity-layout-tool/issues/751)) ([221a463](https://github.com/andymai/gridfinity-layout-tool/commit/221a4634db52207face06f76073217b1555f6e73))
- shorten divider length to prevent bowing and align lip with gridfinity spec ([e55dc1c](https://github.com/andymai/gridfinity-layout-tool/commit/e55dc1c4666c5e4b0dd3da2cf0a7c612cd6bbba5))
- shorten divider length to prevent bowing, align lip with gridfinity spec ([#569](https://github.com/andymai/gridfinity-layout-tool/issues/569)) ([002d1c5](https://github.com/andymai/gridfinity-layout-tool/commit/002d1c5dd563d5a4ba1b1f47d7dfdadf8590e936))
- **slicer:** use correct `file=` parameter in protocol handler URLs ([#872](https://github.com/andymai/gridfinity-layout-tool/issues/872)) ([87e5118](https://github.com/andymai/gridfinity-layout-tool/commit/87e51187a4ce16d9319ed7566b130e024a15d2ec))
- snap staging drag to nearest valid position to prevent flickering ([#719](https://github.com/andymai/gridfinity-layout-tool/issues/719)) ([5bb4bb0](https://github.com/andymai/gridfinity-layout-tool/commit/5bb4bb0df8afc164b514b8ccc3628e8ea8d8d0df))
- start wall slot cuts at floor surface, not socket interface ([d006f59](https://github.com/andymai/gridfinity-layout-tool/commit/d006f59c8a1ec28c66e397a2f851987040110bff))
- stash rotate button clipping and move-to-grid context menu ([#837](https://github.com/andymai/gridfinity-layout-tool/issues/837)) ([f14cc84](https://github.com/andymai/gridfinity-layout-tool/commit/f14cc841d4a579d46e12b8be6776ea1185fe2e79))
- **storage:** fix www→canonical migration library merge and edge cases ([#860](https://github.com/andymai/gridfinity-layout-tool/issues/860)) ([a391b6c](https://github.com/andymai/gridfinity-layout-tool/commit/a391b6cc3d06ae69a7d4d7165a784c71bdbb9c6b))
- **storage:** make clearAllData async to prevent IndexedDB reload race ([#889](https://github.com/andymai/gridfinity-layout-tool/issues/889)) ([c4cf9c9](https://github.com/andymai/gridfinity-layout-tool/commit/c4cf9c929f392401ff1429a487615214fca48b3f))
- **storage:** salvage layouts with bin collisions instead of rejecting ([#819](https://github.com/andymai/gridfinity-layout-tool/issues/819)) ([fb65d19](https://github.com/andymai/gridfinity-layout-tool/commit/fb65d19ab417512a373e18e2a656f12dd2805886))
- **sw:** exclude wwwMigration chunk from service worker precache ([#866](https://github.com/andymai/gridfinity-layout-tool/issues/866)) ([7081a81](https://github.com/andymai/gridfinity-layout-tool/commit/7081a81060e8e8058265c71fc1219d35089cd246))
- **types:** accept nullable activeLayoutId in resolveLayout ([#746](https://github.com/andymai/gridfinity-layout-tool/issues/746)) ([a6e462b](https://github.com/andymai/gridfinity-layout-tool/commit/a6e462be5ecec75f3ae4f35fe45d3d3cf94735d4))
- update tests for post-merge API changes ([1e0debc](https://github.com/andymai/gridfinity-layout-tool/commit/1e0debc6988f7850dc2978afee35cb6881b1a65a))
- **validation:** reject zero/negative dimensions in type guards ([#743](https://github.com/andymai/gridfinity-layout-tool/issues/743)) ([7124558](https://github.com/andymai/gridfinity-layout-tool/commit/7124558dd8a1e3f5cbb9a5288b9d2f340a9781dc))
- widen onRemediate prop type to accept sync callbacks ([#637](https://github.com/andymai/gridfinity-layout-tool/issues/637)) ([df0ece3](https://github.com/andymai/gridfinity-layout-tool/commit/df0ece38a421326c5515ce67c2314f424a754d29))
- widen return types to include LayoutLibraryLimitError ([#770](https://github.com/andymai/gridfinity-layout-tool/issues/770)) ([063c570](https://github.com/andymai/gridfinity-layout-tool/commit/063c5700b9839a8cc81d17e365382b5ef5c1ad7a))
- **www-migration:** fix empty-layout bug and add canonical IDB integrity verification ([#862](https://github.com/andymai/gridfinity-layout-tool/issues/862)) ([fa72d5c](https://github.com/andymai/gridfinity-layout-tool/commit/fa72d5c95bdad9933e0cadd390fe2cebc1f48cc3))
- **www-migration:** handle blank iframe onload before bridge navigates ([#864](https://github.com/andymai/gridfinity-layout-tool/issues/864)) ([98ff871](https://github.com/andymai/gridfinity-layout-tool/commit/98ff871989fca2ae2f10dfbc0a3bbe281ef4e4cb))

### Performance

- **baseplate:** add intermediate slab-with-pockets cache and increase cache sizes ([#910](https://github.com/andymai/gridfinity-layout-tool/issues/910)) ([026deb9](https://github.com/andymai/gridfinity-layout-tool/commit/026deb92a0e62113f6ae79abb154e891a984361a))
- **baseplate:** add worker pool for parallel split piece generation ([#911](https://github.com/andymai/gridfinity-layout-tool/issues/911)) ([c625f46](https://github.com/andymai/gridfinity-layout-tool/commit/c625f468d303d3d826cfea14cf709ae3128d2036))
- **baseplate:** batch all CSG boolean operations into single passes ([#908](https://github.com/andymai/gridfinity-layout-tool/issues/908)) ([0ca8dca](https://github.com/andymai/gridfinity-layout-tool/commit/0ca8dca1ec12891f9010a7e461e13eedde1ad61e))
- **baseplate:** optimize tessellation with adaptive tolerance and skip edge mesh ([#912](https://github.com/andymai/gridfinity-layout-tool/issues/912)) ([20ca5fc](https://github.com/andymai/gridfinity-layout-tool/commit/20ca5fccda82692baf26ffa6b121f9446e66a5b6))
- cache assembled shell (base + box + lip) across generation calls ([#581](https://github.com/andymai/gridfinity-layout-tool/issues/581)) ([966d6b2](https://github.com/andymai/gridfinity-layout-tool/commit/966d6b2cb9f6aec0465ae604f5c11271d0bc0e5b))
- cache intermediate shapes across generation calls ([#580](https://github.com/andymai/gridfinity-layout-tool/issues/580)) ([ac6bdfb](https://github.com/andymai/gridfinity-layout-tool/commit/ac6bdfb52df256ff6a34aff42e130f1b2069e276))
- optimize 3D preview rendering and grid computations ([#612](https://github.com/andymai/gridfinity-layout-tool/issues/612)) ([f1c0e63](https://github.com/andymai/gridfinity-layout-tool/commit/f1c0e63dd7d10e644283b094a8af915d08d0c4ea))
- optimize bin designer generation pipeline ([#686](https://github.com/andymai/gridfinity-layout-tool/issues/686)) ([fc3bfb8](https://github.com/andymai/gridfinity-layout-tool/commit/fc3bfb85513e640cac9117d339e1e5c4e093afe1))
- reduce main bundle size by 27% via lazy loading ([#817](https://github.com/andymai/gridfinity-layout-tool/issues/817)) ([5c0696b](https://github.com/andymai/gridfinity-layout-tool/commit/5c0696b68786872fb5214db948759d65588e22b9))
- **tests:** eliminate redundant cleanup, real-timer sleeps, and unnecessary overhead ([#884](https://github.com/andymai/gridfinity-layout-tool/issues/884)) ([fc5a19d](https://github.com/andymai/gridfinity-layout-tool/commit/fc5a19dea820cd33b086b1eef2ea351ececde698))
- use brepjs composeTransforms for wall pattern generation ([#702](https://github.com/andymai/gridfinity-layout-tool/issues/702)) ([dbaa95c](https://github.com/andymai/gridfinity-layout-tool/commit/dbaa95c7a0be75c6cfcfb2150551648b2f7eacf6))

## [3.54.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.54.1...gridfinity-layout-tool-v3.54.2) (2026-03-04)

### Bug Fixes

- make half-lap connectors work with stacking lip ([#1034](https://github.com/andymai/gridfinity-layout-tool/issues/1034)) ([2ead738](https://github.com/andymai/gridfinity-layout-tool/commit/2ead7386c86484dbf68d909a803aa5c3ff09f0e8))

## [3.54.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.54.0...gridfinity-layout-tool-v3.54.1) (2026-03-04)

### Bug Fixes

- correct half-lap clearance to 0.1mm per side and add depth relief ([#1031](https://github.com/andymai/gridfinity-layout-tool/issues/1031)) ([7b454c2](https://github.com/andymai/gridfinity-layout-tool/commit/7b454c2718e6ab7a9d8e823bf1100b8397a88a85))

## [3.54.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.53.4...gridfinity-layout-tool-v3.54.0) (2026-03-04)

### Features

- add half-lap wall connectors for thin walls (&lt; 1.4mm) ([#1029](https://github.com/andymai/gridfinity-layout-tool/issues/1029)) ([c98410f](https://github.com/andymai/gridfinity-layout-tool/commit/c98410f4107fe1bb7b546518191554584161ac17))

## [3.53.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.53.3...gridfinity-layout-tool-v3.53.4) (2026-03-04)

### Bug Fixes

- overhaul split bin generation chain ([#1027](https://github.com/andymai/gridfinity-layout-tool/issues/1027)) ([270f768](https://github.com/andymai/gridfinity-layout-tool/commit/270f76843b2cd94bd8ea9b1c436156e62e25e9b9))

## [3.53.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.53.2...gridfinity-layout-tool-v3.53.3) (2026-03-03)

### Bug Fixes

- floor tongue skipped at default wall thickness due to floating point ([3cfbe68](https://github.com/andymai/gridfinity-layout-tool/commit/3cfbe68eef946d3007a1bc356d740fdca4e03031))

## [3.53.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.53.1...gridfinity-layout-tool-v3.53.2) (2026-03-03)

### Bug Fixes

- make split connector booleans robust for threaded OCCT builds ([#1023](https://github.com/andymai/gridfinity-layout-tool/issues/1023)) ([58e9810](https://github.com/andymai/gridfinity-layout-tool/commit/58e98106b1f21fe5022b52aefcb56cfd3b16267f))

## [3.53.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.53.0...gridfinity-layout-tool-v3.53.1) (2026-03-03)

### Bug Fixes

- render split bin pieces in both assembled and exploded modes ([#1021](https://github.com/andymai/gridfinity-layout-tool/issues/1021)) ([bd1dd8a](https://github.com/andymai/gridfinity-layout-tool/commit/bd1dd8ac50b536d537a5be61a8d8f8fb4c37f23f))

## [3.53.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.52.1...gridfinity-layout-tool-v3.53.0) (2026-03-03)

### Features

- always show ToolSwitcher in baseplate generator header ([#1019](https://github.com/andymai/gridfinity-layout-tool/issues/1019)) ([8e6f0e8](https://github.com/andymai/gridfinity-layout-tool/commit/8e6f0e894632cc9ab5e9c8fcf1bb30d134d08082))

## [3.52.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.52.0...gridfinity-layout-tool-v3.52.1) (2026-03-03)

### Bug Fixes

- remove stacking lip from split bin interior cut faces ([#1017](https://github.com/andymai/gridfinity-layout-tool/issues/1017)) ([f9661c4](https://github.com/andymai/gridfinity-layout-tool/commit/f9661c422ac0936a71afc75374433f8d7d8aeea5))

## [3.52.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.51.4...gridfinity-layout-tool-v3.52.0) (2026-03-03)

### Features

- shared ref-counted worker pool for parallel split operations ([#1015](https://github.com/andymai/gridfinity-layout-tool/issues/1015)) ([74683c2](https://github.com/andymai/gridfinity-layout-tool/commit/74683c2147226b1453d44c5f4e4786e85210a318))

## [3.51.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.51.3...gridfinity-layout-tool-v3.51.4) (2026-03-03)

### Bug Fixes

- re-enable threaded WASM for OpenCascade ([#1013](https://github.com/andymai/gridfinity-layout-tool/issues/1013)) ([b855ab0](https://github.com/andymai/gridfinity-layout-tool/commit/b855ab0d328235359daf7405a56eb4fcdb467048))

## [3.51.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.51.2...gridfinity-layout-tool-v3.51.3) (2026-03-03)

### Bug Fixes

- disable threaded WASM — Emscripten pthreads incompatible with Vite ([#1011](https://github.com/andymai/gridfinity-layout-tool/issues/1011)) ([9bc5d46](https://github.com/andymai/gridfinity-layout-tool/commit/9bc5d4691d531cf0da3c1faa5a5f7bf3bcc7ff6a))

## [3.51.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.51.1...gridfinity-layout-tool-v3.51.2) (2026-03-03)

### Bug Fixes

- resolve pthread worker script path for threaded WASM ([#1009](https://github.com/andymai/gridfinity-layout-tool/issues/1009)) ([3cb854f](https://github.com/andymai/gridfinity-layout-tool/commit/3cb854fc763d04c82e61441c883a4ae4e770b62f))

## [3.51.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.51.0...gridfinity-layout-tool-v3.51.1) (2026-03-03)

### Bug Fixes

- retry WASM worker init on failure and fix preload cache mismatch ([#1007](https://github.com/andymai/gridfinity-layout-tool/issues/1007)) ([1619038](https://github.com/andymai/gridfinity-layout-tool/commit/1619038123a9196fd85e65da3efc75945140462a))

## [3.51.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.50.5...gridfinity-layout-tool-v3.51.0) (2026-03-03)

### Features

- add alignment connectors to split bin exports ([#1004](https://github.com/andymai/gridfinity-layout-tool/issues/1004)) ([c1361b2](https://github.com/andymai/gridfinity-layout-tool/commit/c1361b2af466613bbfa1ffb98813ec39468e36c7))

## [3.50.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.50.4...gridfinity-layout-tool-v3.50.5) (2026-03-02)

### Bug Fixes

- polyfill Symbol.dispose for brepjs compatibility with older browsers ([#996](https://github.com/andymai/gridfinity-layout-tool/issues/996)) ([bac311d](https://github.com/andymai/gridfinity-layout-tool/commit/bac311ddd8c29071497b33b44d5311b8a8993589))

## [3.50.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.50.3...gridfinity-layout-tool-v3.50.4) (2026-03-02)

### Bug Fixes

- restore locateFile override for WASM loading in ES module workers ([#994](https://github.com/andymai/gridfinity-layout-tool/issues/994)) ([f07ef47](https://github.com/andymai/gridfinity-layout-tool/commit/f07ef471204c36125c9b9e743f5fd632cfa61d63))

## [3.50.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.50.2...gridfinity-layout-tool-v3.50.3) (2026-03-02)

### Bug Fixes

- **deps:** upgrade brepjs 8.3.0→8.8.8 and brepjs-opencascade 0.7.2→0.8.2 ([#992](https://github.com/andymai/gridfinity-layout-tool/issues/992)) ([7f29e88](https://github.com/andymai/gridfinity-layout-tool/commit/7f29e880bd962c7b6701e864543c240eaaa742d5))

## [3.50.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.50.1...gridfinity-layout-tool-v3.50.2) (2026-03-02)

### Bug Fixes

- **deps:** scope minimatch overrides to preserve v3 API for eslint plugins ([#990](https://github.com/andymai/gridfinity-layout-tool/issues/990)) ([b9bb32c](https://github.com/andymai/gridfinity-layout-tool/commit/b9bb32c4bd9af3bf8c926a1f60bdbcadfd85ea59))

## [3.50.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.50.0...gridfinity-layout-tool-v3.50.1) (2026-03-02)

### Bug Fixes

- **deps:** resolve 5 high-severity Dependabot alerts via npm overrides ([#988](https://github.com/andymai/gridfinity-layout-tool/issues/988)) ([0b6e3a1](https://github.com/andymai/gridfinity-layout-tool/commit/0b6e3a121c43ef7bd99869eed7f1670f96624ea1))

## [3.50.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.49.0...gridfinity-layout-tool-v3.50.0) (2026-03-02)

### Features

- **generation:** add magnet support for half-unit bins and baseplates ([#920](https://github.com/andymai/gridfinity-layout-tool/issues/920)) ([f4081a0](https://github.com/andymai/gridfinity-layout-tool/commit/f4081a0fbb7557133ba4d6b926bb6ec09df953c8))

## [3.49.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.48.0...gridfinity-layout-tool-v3.49.0) (2026-03-01)

### Features

- **result:** add useResultToast hook with recovery hints ([#973](https://github.com/andymai/gridfinity-layout-tool/issues/973)) ([ef42261](https://github.com/andymai/gridfinity-layout-tool/commit/ef42261b383b24aff2d4793eae9900dad9d034d7))

## [3.48.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.47.0...gridfinity-layout-tool-v3.48.0) (2026-03-01)

### Features

- **store:** add extracted selector hooks for cross-store derivations ([#970](https://github.com/andymai/gridfinity-layout-tool/issues/970)) ([735b39c](https://github.com/andymai/gridfinity-layout-tool/commit/735b39c8232fb4b430b4a12c572f6e7ba3d0150f))

## [3.47.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.46.0...gridfinity-layout-tool-v3.47.0) (2026-03-01)

### Features

- **export:** make 3MF the default export format ([#966](https://github.com/andymai/gridfinity-layout-tool/issues/966)) ([a4bc7af](https://github.com/andymai/gridfinity-layout-tool/commit/a4bc7af9fe15e46b8e226ab4cac49b0a747e18a1))

## [3.46.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.45.0...gridfinity-layout-tool-v3.46.0) (2026-03-01)

### Features

- **bin-designer:** cutout editor UX polish ([#964](https://github.com/andymai/gridfinity-layout-tool/issues/964)) ([8abacea](https://github.com/andymai/gridfinity-layout-tool/commit/8abacea39c0b32c7ca2123fd8e7391165cd00279))

## [3.45.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.44.0...gridfinity-layout-tool-v3.45.0) (2026-03-01)

### Features

- **bin-designer:** improve cutout editor onboarding and discoverability ([#962](https://github.com/andymai/gridfinity-layout-tool/issues/962)) ([fb059c7](https://github.com/andymai/gridfinity-layout-tool/commit/fb059c77e50e4812f33a3a13680edc8123455531))

## [3.44.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.43.0...gridfinity-layout-tool-v3.44.0) (2026-03-01)

### Features

- **generation:** indexedDB WASM module caching + shared pool compilation ([#950](https://github.com/andymai/gridfinity-layout-tool/issues/950)) ([980f8ae](https://github.com/andymai/gridfinity-layout-tool/commit/980f8ae36ed3e9c764c3ec73de0a1009c9784fee))

## [3.43.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.42.1...gridfinity-layout-tool-v3.43.0) (2026-03-01)

### Features

- **generation:** shared BridgeManager with WASM preloading ([#948](https://github.com/andymai/gridfinity-layout-tool/issues/948)) ([9b0d0bb](https://github.com/andymai/gridfinity-layout-tool/commit/9b0d0bbe571050f2297348a7f11c9879054d21e4))

## [3.42.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.42.0...gridfinity-layout-tool-v3.42.1) (2026-03-01)

### Bug Fixes

- **e2e:** update Playwright tests for current UI state ([#946](https://github.com/andymai/gridfinity-layout-tool/issues/946)) ([063131a](https://github.com/andymai/gridfinity-layout-tool/commit/063131a9099f8a53ccc3c334173f7c8176ad86e8))

## [3.42.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.41.0...gridfinity-layout-tool-v3.42.0) (2026-03-01)

### Features

- **baseplate:** improve panel hierarchy, loading UX, and section transitions ([#944](https://github.com/andymai/gridfinity-layout-tool/issues/944)) ([4262810](https://github.com/andymai/gridfinity-layout-tool/commit/426281021610e285f7a092e9e5676a3a6f8ef2e1))

## [3.41.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.40.0...gridfinity-layout-tool-v3.41.0) (2026-02-28)

### Features

- **toolswitcher:** shorten labels to Layout / Bins / Baseplate ([#942](https://github.com/andymai/gridfinity-layout-tool/issues/942)) ([2895f54](https://github.com/andymai/gridfinity-layout-tool/commit/2895f54d2cf05877e732ff18b4a4a4f026894ace))

## [3.40.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.39.0...gridfinity-layout-tool-v3.40.0) (2026-02-28)

### Features

- **baseplate:** 3D preview visual polish ([#939](https://github.com/andymai/gridfinity-layout-tool/issues/939)) ([7860d29](https://github.com/andymai/gridfinity-layout-tool/commit/7860d297c333b6164fd72b1778b2648b9ef8285b))

## [3.39.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.38.0...gridfinity-layout-tool-v3.39.0) (2026-02-28)

### Features

- **baseplate:** graduate generator and add SEO landing page ([#937](https://github.com/andymai/gridfinity-layout-tool/issues/937)) ([7a54033](https://github.com/andymai/gridfinity-layout-tool/commit/7a5403395f3d3ec281c884b81a621a51f1759771))

## [3.38.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.37.0...gridfinity-layout-tool-v3.38.0) (2026-02-28)

### Features

- **baseplate:** spatial padding schematic for edge padding section ([#935](https://github.com/andymai/gridfinity-layout-tool/issues/935)) ([994fcac](https://github.com/andymai/gridfinity-layout-tool/commit/994fcac178791a6d2c5c6ab2e01b02b152fbd554))

## [3.37.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.36.0...gridfinity-layout-tool-v3.37.0) (2026-02-28)

### Features

- **baseplate:** shared ExportDialog with parallel export and slicer integration ([#932](https://github.com/andymai/gridfinity-layout-tool/issues/932)) ([2a8dfe1](https://github.com/andymai/gridfinity-layout-tool/commit/2a8dfe1daec3f2d780e9ce30f5e1c4f90212ad0d))

## [3.36.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.35.1...gridfinity-layout-tool-v3.36.0) (2026-02-25)

### Features

- **layers:** replace bin palette panel with compact popover toolbar ([#929](https://github.com/andymai/gridfinity-layout-tool/issues/929)) ([3a5b6c4](https://github.com/andymai/gridfinity-layout-tool/commit/3a5b6c4febe02f177e09c35748c15a617a2dd718))

## [3.35.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.35.0...gridfinity-layout-tool-v3.35.1) (2026-02-25)

### Bug Fixes

- **generation:** address PR review feedback for slot export fix ([#927](https://github.com/andymai/gridfinity-layout-tool/issues/927)) ([2443223](https://github.com/andymai/gridfinity-layout-tool/commit/244322370ce6c58b8065c5d30e8a6eb87ceae4f4))

## [3.35.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.34.1...gridfinity-layout-tool-v3.35.0) (2026-02-25)

### Features

- **baseplate:** add edge lines, improve tessellation, and polish 3D preview ([#925](https://github.com/andymai/gridfinity-layout-tool/issues/925)) ([985d314](https://github.com/andymai/gridfinity-layout-tool/commit/985d3146e9bcdd86e9dad032df1c374629df0264))

## [3.34.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.34.0...gridfinity-layout-tool-v3.34.1) (2026-02-25)

### Bug Fixes

- **baseplate:** defer worker pool exposure until WASM init completes ([#922](https://github.com/andymai/gridfinity-layout-tool/issues/922)) ([2884057](https://github.com/andymai/gridfinity-layout-tool/commit/28840570d8fbffbf7c21c6e3e3e7f2084121677c))
- **generation:** resolve non-manifold slot geometry on STL export ([#921](https://github.com/andymai/gridfinity-layout-tool/issues/921)) ([#923](https://github.com/andymai/gridfinity-layout-tool/issues/923)) ([4b328d6](https://github.com/andymai/gridfinity-layout-tool/commit/4b328d6017d3d7fb29760ee739dd8a851745344c))

## [3.34.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.33.7...gridfinity-layout-tool-v3.34.0) (2026-02-25)

### Features

- **baseplate:** add custom grid size with "Synced with layout" toggle ([#918](https://github.com/andymai/gridfinity-layout-tool/issues/918)) ([fa18138](https://github.com/andymai/gridfinity-layout-tool/commit/fa181380a560f59b0226b425702fc13c75e48972))

## [3.33.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.33.6...gridfinity-layout-tool-v3.33.7) (2026-02-25)

### Bug Fixes

- **ci:** remove duplicate push trigger for release-please branch ([#917](https://github.com/andymai/gridfinity-layout-tool/issues/917)) ([3c3b250](https://github.com/andymai/gridfinity-layout-tool/commit/3c3b2509092a6aec4e37f5f923d713ece86296fd))
- **i18n:** eliminate CLS from fullscreen loading spinner on initial render ([#915](https://github.com/andymai/gridfinity-layout-tool/issues/915)) ([3adfbe1](https://github.com/andymai/gridfinity-layout-tool/commit/3adfbe1273e22cf86fd4be6eb471315992c692c2))

## [3.33.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.33.5...gridfinity-layout-tool-v3.33.6) (2026-02-25)

### Performance

- **baseplate:** add intermediate slab-with-pockets cache and increase cache sizes ([#910](https://github.com/andymai/gridfinity-layout-tool/issues/910)) ([026deb9](https://github.com/andymai/gridfinity-layout-tool/commit/026deb92a0e62113f6ae79abb154e891a984361a))
- **baseplate:** add worker pool for parallel split piece generation ([#911](https://github.com/andymai/gridfinity-layout-tool/issues/911)) ([c625f46](https://github.com/andymai/gridfinity-layout-tool/commit/c625f468d303d3d826cfea14cf709ae3128d2036))

## [3.33.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.33.4...gridfinity-layout-tool-v3.33.5) (2026-02-25)

### Performance

- **baseplate:** optimize tessellation with adaptive tolerance and skip edge mesh ([#912](https://github.com/andymai/gridfinity-layout-tool/issues/912)) ([20ca5fc](https://github.com/andymai/gridfinity-layout-tool/commit/20ca5fccda82692baf26ffa6b121f9446e66a5b6))

## [3.33.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.33.3...gridfinity-layout-tool-v3.33.4) (2026-02-25)

### Performance

- **baseplate:** batch all CSG boolean operations into single passes ([#908](https://github.com/andymai/gridfinity-layout-tool/issues/908)) ([0ca8dca](https://github.com/andymai/gridfinity-layout-tool/commit/0ca8dca1ec12891f9010a7e461e13eedde1ad61e))

## [3.33.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.33.2...gridfinity-layout-tool-v3.33.3) (2026-02-25)

### Bug Fixes

- **ci:** skip Vercel preview builds for release-please branches ([#906](https://github.com/andymai/gridfinity-layout-tool/issues/906)) ([63919e5](https://github.com/andymai/gridfinity-layout-tool/commit/63919e5cdd21508b87044c3ced6e9fad6f04f2d4))

## [3.33.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.33.1...gridfinity-layout-tool-v3.33.2) (2026-02-25)

### Bug Fixes

- **mobile:** make settings modal responsive on mobile viewports ([#904](https://github.com/andymai/gridfinity-layout-tool/issues/904)) ([a5f3466](https://github.com/andymai/gridfinity-layout-tool/commit/a5f3466c07bb54400e2ea88e8002350898a9ee2e))

## [3.33.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.33.0...gridfinity-layout-tool-v3.33.1) (2026-02-25)

### Bug Fixes

- **baseplate:** pin fractional half-units to edge positions in split tiling ([#902](https://github.com/andymai/gridfinity-layout-tool/issues/902)) ([7af94ea](https://github.com/andymai/gridfinity-layout-tool/commit/7af94ea7be9094087b48d29cf2dcb3b6422ef3a8))

## [3.33.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.32.0...gridfinity-layout-tool-v3.33.0) (2026-02-25)

### Features

- **baseplate:** add dovetail connectors for split baseplate pieces ([#900](https://github.com/andymai/gridfinity-layout-tool/issues/900)) ([0e36ab9](https://github.com/andymai/gridfinity-layout-tool/commit/0e36ab9850cb77de24c6c4a665890af1f1b7f657))

## [3.32.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.31.0...gridfinity-layout-tool-v3.32.0) (2026-02-25)

### Features

- **baseplate:** replace greedy 1D split with optimal 2D tiling ([#898](https://github.com/andymai/gridfinity-layout-tool/issues/898)) ([a18622c](https://github.com/andymai/gridfinity-layout-tool/commit/a18622c868e183aeb9211532a231d5bbde4eef27))

## [3.31.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.30.0...gridfinity-layout-tool-v3.31.0) (2026-02-25)

### Features

- **baseplate:** add magnet holes and direct mesh generator ([#896](https://github.com/andymai/gridfinity-layout-tool/issues/896)) ([d7804c4](https://github.com/andymai/gridfinity-layout-tool/commit/d7804c48bfc1bd454439b568f94cba0ce60027ee))

## [3.30.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.29.0...gridfinity-layout-tool-v3.30.0) (2026-02-24)

### Features

- **baseplate:** add standalone baseplate generator ([#892](https://github.com/andymai/gridfinity-layout-tool/issues/892)) ([94c8f49](https://github.com/andymai/gridfinity-layout-tool/commit/94c8f49d5492c3b05c33c51e1430d1ee8f66eb5e))

## [3.29.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.28.1...gridfinity-layout-tool-v3.29.0) (2026-02-24)

### Features

- **bin-designer:** auto-enable half-bin mode when fractional dimension is typed ([#893](https://github.com/andymai/gridfinity-layout-tool/issues/893)) ([d26a4bc](https://github.com/andymai/gridfinity-layout-tool/commit/d26a4bcc4ef822e6943370e872c535c715dcf2c3))

## [3.28.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.28.0...gridfinity-layout-tool-v3.28.1) (2026-02-24)

### Bug Fixes

- **ci:** resolve post-merge ESLint errors in InitErrorFallback and report handler ([7c38671](https://github.com/andymai/gridfinity-layout-tool/commit/7c386710962da69d7073c7040a2de9d5f7767053))
- **security:** address 8 security audit findings (H-1 through L-4) ([#888](https://github.com/andymai/gridfinity-layout-tool/issues/888)) ([1599490](https://github.com/andymai/gridfinity-layout-tool/commit/1599490056d3dfbf7c4c7a4709566cd93e717d07))

## [3.28.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.10...gridfinity-layout-tool-v3.28.0) (2026-02-24)

### Features

- **analytics:** replace Vercel heartbeat with rich PostHog heartbeat ([#886](https://github.com/andymai/gridfinity-layout-tool/issues/886)) ([ec2070f](https://github.com/andymai/gridfinity-layout-tool/commit/ec2070f8dcbc49c88bca9764eed918dcace53739))

### Bug Fixes

- **storage:** make clearAllData async to prevent IndexedDB reload race ([#889](https://github.com/andymai/gridfinity-layout-tool/issues/889)) ([c4cf9c9](https://github.com/andymai/gridfinity-layout-tool/commit/c4cf9c929f392401ff1429a487615214fca48b3f))

## [3.27.10](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.9...gridfinity-layout-tool-v3.27.10) (2026-02-23)

### Performance

- **tests:** eliminate redundant cleanup, real-timer sleeps, and unnecessary overhead ([#884](https://github.com/andymai/gridfinity-layout-tool/issues/884)) ([fc5a19d](https://github.com/andymai/gridfinity-layout-tool/commit/fc5a19dea820cd33b086b1eef2ea351ececde698))

## [3.27.9](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.8...gridfinity-layout-tool-v3.27.9) (2026-02-23)

### Bug Fixes

- cls loading spinner, mobile resize, and vibrate guards ([#876](https://github.com/andymai/gridfinity-layout-tool/issues/876)) ([74074ba](https://github.com/andymai/gridfinity-layout-tool/commit/74074ba795fa878c2f4f6ce6b79cf00bf39437e2))
- **mobile:** use portrait-oriented default drawer size on mobile ([#878](https://github.com/andymai/gridfinity-layout-tool/issues/878)) ([94b0313](https://github.com/andymai/gridfinity-layout-tool/commit/94b031391d3da1fd079bc0300528b4fc92bea126))

## [3.27.8](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.7...gridfinity-layout-tool-v3.27.8) (2026-02-23)

### Bug Fixes

- **cls:** eliminate loading spinner CLS regression from IndexedDB migration ([#874](https://github.com/andymai/gridfinity-layout-tool/issues/874)) ([a4b2241](https://github.com/andymai/gridfinity-layout-tool/commit/a4b2241f1d72186d5c23d383dea5db496fad8876))

## [3.27.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.6...gridfinity-layout-tool-v3.27.7) (2026-02-23)

### Bug Fixes

- **slicer:** use correct `file=` parameter in protocol handler URLs ([#872](https://github.com/andymai/gridfinity-layout-tool/issues/872)) ([87e5118](https://github.com/andymai/gridfinity-layout-tool/commit/87e51187a4ce16d9319ed7566b130e024a15d2ec))

## [3.27.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.5...gridfinity-layout-tool-v3.27.6) (2026-02-23)

### Bug Fixes

- **bin-designer:** poll blob URL after upload to handle CDN propagation delay ([#870](https://github.com/andymai/gridfinity-layout-tool/issues/870)) ([f07bb3c](https://github.com/andymai/gridfinity-layout-tool/commit/f07bb3cd77ed1e976bb7b101d3add0209c4d46a6))

## [3.27.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.4...gridfinity-layout-tool-v3.27.5) (2026-02-23)

### Bug Fixes

- **bin-designer:** use Override in 3MF content types for slicer compatibility ([#868](https://github.com/andymai/gridfinity-layout-tool/issues/868)) ([4d69971](https://github.com/andymai/gridfinity-layout-tool/commit/4d699713eb25cf250c7a13ba712f5a1f49a83566))

## [3.27.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.3...gridfinity-layout-tool-v3.27.4) (2026-02-23)

### Bug Fixes

- **sw:** exclude wwwMigration chunk from service worker precache ([#866](https://github.com/andymai/gridfinity-layout-tool/issues/866)) ([7081a81](https://github.com/andymai/gridfinity-layout-tool/commit/7081a81060e8e8058265c71fc1219d35089cd246))

## [3.27.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.2...gridfinity-layout-tool-v3.27.3) (2026-02-23)

### Bug Fixes

- **www-migration:** handle blank iframe onload before bridge navigates ([#864](https://github.com/andymai/gridfinity-layout-tool/issues/864)) ([98ff871](https://github.com/andymai/gridfinity-layout-tool/commit/98ff871989fca2ae2f10dfbc0a3bbe281ef4e4cb))

## [3.27.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.1...gridfinity-layout-tool-v3.27.2) (2026-02-23)

### Bug Fixes

- **www-migration:** fix empty-layout bug and add canonical IDB integrity verification ([#862](https://github.com/andymai/gridfinity-layout-tool/issues/862)) ([fa72d5c](https://github.com/andymai/gridfinity-layout-tool/commit/fa72d5c95bdad9933e0cadd390fe2cebc1f48cc3))

## [3.27.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.27.0...gridfinity-layout-tool-v3.27.1) (2026-02-23)

### Bug Fixes

- **bin-designer:** fix Open in Slicer 400 error and clean up test warnings ([#859](https://github.com/andymai/gridfinity-layout-tool/issues/859)) ([f0f4398](https://github.com/andymai/gridfinity-layout-tool/commit/f0f4398e68d7c1b846d7f470a7c36a92b1e339ea))
- **storage:** fix www→canonical migration library merge and edge cases ([#860](https://github.com/andymai/gridfinity-layout-tool/issues/860)) ([a391b6c](https://github.com/andymai/gridfinity-layout-tool/commit/a391b6cc3d06ae69a7d4d7165a784c71bdbb9c6b))

## [3.27.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.26.3...gridfinity-layout-tool-v3.27.0) (2026-02-23)

### Features

- **storage:** www → canonical domain storage migration ([#856](https://github.com/andymai/gridfinity-layout-tool/issues/856)) ([582f3e3](https://github.com/andymai/gridfinity-layout-tool/commit/582f3e309cc7c3ccf6ffdd4d34192ff066494412))

## [3.26.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.26.2...gridfinity-layout-tool-v3.26.3) (2026-02-23)

### Bug Fixes

- **bin-designer:** fix Open in Slicer 403 by checking all Vercel URL env vars ([#854](https://github.com/andymai/gridfinity-layout-tool/issues/854)) ([13dea6a](https://github.com/andymai/gridfinity-layout-tool/commit/13dea6af95a7e7eeaa60bede353007032150742b))

## [3.26.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.26.1...gridfinity-layout-tool-v3.26.2) (2026-02-22)

### Bug Fixes

- **bin-designer:** fix Open in Slicer firing download instead of opening app ([#852](https://github.com/andymai/gridfinity-layout-tool/issues/852)) ([9654a00](https://github.com/andymai/gridfinity-layout-tool/commit/9654a003c965bf82ab912bbb1b7f76e4c2fb4dd5))

## [3.26.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.26.0...gridfinity-layout-tool-v3.26.1) (2026-02-22)

### Bug Fixes

- **bin-designer:** fix export dialog bugs and UX issues ([#850](https://github.com/andymai/gridfinity-layout-tool/issues/850)) ([9b1ba6b](https://github.com/andymai/gridfinity-layout-tool/commit/9b1ba6ba87ba3a29fd0cc32f40a9931b76b990d6))

## [3.26.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.25.0...gridfinity-layout-tool-v3.26.0) (2026-02-22)

### Features

- **api:** add hourly cron to clean up expired slicer-temp blobs ([#848](https://github.com/andymai/gridfinity-layout-tool/issues/848)) ([4bac1f8](https://github.com/andymai/gridfinity-layout-tool/commit/4bac1f86a3c1c10eb4524b6d20e6d9af3cd4c294))

## [3.25.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.24.0...gridfinity-layout-tool-v3.25.0) (2026-02-22)

### Features

- **bin-designer:** add Open in Slicer deep-link export ([#846](https://github.com/andymai/gridfinity-layout-tool/issues/846)) ([39d70df](https://github.com/andymai/gridfinity-layout-tool/commit/39d70df3ca6e33b5e7684389e3bba8763f8bd08f))

## [3.24.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.23.1...gridfinity-layout-tool-v3.24.0) (2026-02-22)

### Features

- **i18n:** consolidate redundant keys and remove 152 orphaned translations ([#843](https://github.com/andymai/gridfinity-layout-tool/issues/843)) ([aec5e9a](https://github.com/andymai/gridfinity-layout-tool/commit/aec5e9a949b1c97ace78a0a5cf1aa2081fa5c071))

## [3.23.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.23.0...gridfinity-layout-tool-v3.23.1) (2026-02-22)

### Bug Fixes

- **icons:** eliminate transparent corners in favicon and PWA icons ([#840](https://github.com/andymai/gridfinity-layout-tool/issues/840)) ([3c7c03c](https://github.com/andymai/gridfinity-layout-tool/commit/3c7c03cfb371a2f7009fe003acb62563de3d42da))

## [3.23.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.22.1...gridfinity-layout-tool-v3.23.0) (2026-02-22)

### Features

- **ux:** communicate grid interaction failures and surface the stash to new users ([5cd6b46](https://github.com/andymai/gridfinity-layout-tool/commit/5cd6b465ecca9f498b3746a20fd4d957b01d2022))

## [3.22.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.22.0...gridfinity-layout-tool-v3.22.1) (2026-02-21)

### Bug Fixes

- stash rotate button clipping and move-to-grid context menu ([#837](https://github.com/andymai/gridfinity-layout-tool/issues/837)) ([f14cc84](https://github.com/andymai/gridfinity-layout-tool/commit/f14cc841d4a579d46e12b8be6776ea1185fe2e79))

## [3.22.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.21.0...gridfinity-layout-tool-v3.22.0) (2026-02-21)

### Features

- remove delete bin drop zone ([#835](https://github.com/andymai/gridfinity-layout-tool/issues/835)) ([c6bcb69](https://github.com/andymai/gridfinity-layout-tool/commit/c6bcb6931077ba92140f565d39ac958a92a36991))

## [3.21.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.20.0...gridfinity-layout-tool-v3.21.0) (2026-02-21)

### Features

- smart snap placement for bins near collisions ([#832](https://github.com/andymai/gridfinity-layout-tool/issues/832)) ([7e4fdbb](https://github.com/andymai/gridfinity-layout-tool/commit/7e4fdbb5f641078e4a9477ad08366bf63bdf1b89))

## [3.20.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.19.0...gridfinity-layout-tool-v3.20.0) (2026-02-21)

### Features

- **print:** unify filament estimates with analytical volume model, add nozzle size setting ([#829](https://github.com/andymai/gridfinity-layout-tool/issues/829)) ([284548c](https://github.com/andymai/gridfinity-layout-tool/commit/284548ca6b529a5d40d6d1909a0eb05293cd79fd))

## [3.19.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.18.4...gridfinity-layout-tool-v3.19.0) (2026-02-21)

### Features

- **layers:** layer height UX overhaul ([#816](https://github.com/andymai/gridfinity-layout-tool/issues/816)) ([af597c0](https://github.com/andymai/gridfinity-layout-tool/commit/af597c088fbb0115ee1aa262481f4bb38d462374))

### Bug Fixes

- **print-export:** fix multiple bugs and i18n issues in print modal ([#827](https://github.com/andymai/gridfinity-layout-tool/issues/827)) ([89117a1](https://github.com/andymai/gridfinity-layout-tool/commit/89117a1bcd4960612b65ae82b898c46974a485fa))

## [3.18.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.18.3...gridfinity-layout-tool-v3.18.4) (2026-02-20)

### Bug Fixes

- **design-linking:** reconcile design→grid sync on navigation return ([#821](https://github.com/andymai/gridfinity-layout-tool/issues/821)) ([4405181](https://github.com/andymai/gridfinity-layout-tool/commit/440518123e7d0c5ffa3a5ada21f3f4fc6fc00e58))

## [3.18.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.18.2...gridfinity-layout-tool-v3.18.3) (2026-02-20)

### Bug Fixes

- **storage:** salvage layouts with bin collisions instead of rejecting ([#819](https://github.com/andymai/gridfinity-layout-tool/issues/819)) ([fb65d19](https://github.com/andymai/gridfinity-layout-tool/commit/fb65d19ab417512a373e18e2a656f12dd2805886))

## [3.18.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.18.1...gridfinity-layout-tool-v3.18.2) (2026-02-20)

### Performance

- reduce main bundle size by 27% via lazy loading ([#817](https://github.com/andymai/gridfinity-layout-tool/issues/817)) ([5c0696b](https://github.com/andymai/gridfinity-layout-tool/commit/5c0696b68786872fb5214db948759d65588e22b9))

## [3.18.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.18.0...gridfinity-layout-tool-v3.18.1) (2026-02-20)

### Bug Fixes

- **design-linking:** sync inspector dimension changes to linked designs ([#814](https://github.com/andymai/gridfinity-layout-tool/issues/814)) ([9b94f53](https://github.com/andymai/gridfinity-layout-tool/commit/9b94f53146a8e0de7f41fdb1f3ef46c3b8c8a5f5))

## [3.18.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.17.1...gridfinity-layout-tool-v3.18.0) (2026-02-20)

### Features

- **design-linking:** auto-sync linked bin design dimensions ([#812](https://github.com/andymai/gridfinity-layout-tool/issues/812)) ([e31a86c](https://github.com/andymai/gridfinity-layout-tool/commit/e31a86c826c85aa87253ad034199d7f424090104))

## [3.17.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.17.0...gridfinity-layout-tool-v3.17.1) (2026-02-20)

### Bug Fixes

- resolve TypeScript errors in Vercel API build ([#808](https://github.com/andymai/gridfinity-layout-tool/issues/808)) ([1a39d8b](https://github.com/andymai/gridfinity-layout-tool/commit/1a39d8b6649063eccb73b6af131c01f048062c29))

## [3.17.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.16.1...gridfinity-layout-tool-v3.17.0) (2026-02-19)

### Features

- optimize localStorage with key consolidation and IDB migration ([#806](https://github.com/andymai/gridfinity-layout-tool/issues/806)) ([41f954d](https://github.com/andymai/gridfinity-layout-tool/commit/41f954dcc22483fe56e2b2cbe575b9f5115cc70f))

## [3.16.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.16.0...gridfinity-layout-tool-v3.16.1) (2026-02-19)

### Bug Fixes

- update tests for post-merge API changes ([1e0debc](https://github.com/andymai/gridfinity-layout-tool/commit/1e0debc6988f7850dc2978afee35cb6881b1a65a))

## [3.16.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.15.0...gridfinity-layout-tool-v3.16.0) (2026-02-19)

### Features

- add bulk export/import for all layouts ([#802](https://github.com/andymai/gridfinity-layout-tool/issues/802)) ([a6c5bc7](https://github.com/andymai/gridfinity-layout-tool/commit/a6c5bc75aeed22e68fba71751bf9982c2f085afc))
- add Storage dashboard tab in Settings ([#801](https://github.com/andymai/gridfinity-layout-tool/issues/801)) ([60447b7](https://github.com/andymai/gridfinity-layout-tool/commit/60447b7d5382b76d35165645842102a6df66c112))
- auto-clean localStorage layout backups ([#800](https://github.com/andymai/gridfinity-layout-tool/issues/800)) ([6391445](https://github.com/andymai/gridfinity-layout-tool/commit/6391445e4d37feea3aa1be6a72cdbfc749e4ed58))

## [3.15.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.14.0...gridfinity-layout-tool-v3.15.0) (2026-02-19)

### Features

- migrate library index from localStorage to IndexedDB ([#799](https://github.com/andymai/gridfinity-layout-tool/issues/799)) ([e1068bd](https://github.com/andymai/gridfinity-layout-tool/commit/e1068bda1f034e13e725b75e9b0dd346ca5f7696))

## [3.14.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.9...gridfinity-layout-tool-v3.14.0) (2026-02-19)

### Features

- snapshot history with auto-save, restore, and IndexedDB recovery ([#797](https://github.com/andymai/gridfinity-layout-tool/issues/797)) ([f2bf4ec](https://github.com/andymai/gridfinity-layout-tool/commit/f2bf4ec0596682897403ab02b6082cd94829835a))

## [3.13.9](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.8...gridfinity-layout-tool-v3.13.9) (2026-02-19)

### Bug Fixes

- **bin-designer:** use scrollbar-thin style in saved designs dialog ([#794](https://github.com/andymai/gridfinity-layout-tool/issues/794)) ([f1b8551](https://github.com/andymai/gridfinity-layout-tool/commit/f1b85512e36322314ab33071f74d8a387cb8745e))

## [3.13.8](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.7...gridfinity-layout-tool-v3.13.8) (2026-02-19)

### Bug Fixes

- **bin-designer:** enable scrolling in saved designs dialog with 9+ designs ([#792](https://github.com/andymai/gridfinity-layout-tool/issues/792)) ([872de41](https://github.com/andymai/gridfinity-layout-tool/commit/872de417d9712533f9743033d077bc5862289d6f))

## [3.13.7](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.6...gridfinity-layout-tool-v3.13.7) (2026-02-19)

### Bug Fixes

- **bin-designer:** enable scrolling in saved designs dialog with 9+ designs ([#790](https://github.com/andymai/gridfinity-layout-tool/issues/790)) ([c31fc6b](https://github.com/andymai/gridfinity-layout-tool/commit/c31fc6bc87ab13fd9e4541fe82ca09160b681b9b))

## [3.13.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.5...gridfinity-layout-tool-v3.13.6) (2026-02-19)

### Bug Fixes

- **bin-designer:** use dimension-based tessellation with tight lip tolerance ([#787](https://github.com/andymai/gridfinity-layout-tool/issues/787)) ([54aab1a](https://github.com/andymai/gridfinity-layout-tool/commit/54aab1ab501a5eb2d8fcd73c1834b06fec59fcee))

## [3.13.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.4...gridfinity-layout-tool-v3.13.5) (2026-02-18)

### Bug Fixes

- **bin-designer:** optimize 3D preview for mobile web ([#780](https://github.com/andymai/gridfinity-layout-tool/issues/780)) ([611f257](https://github.com/andymai/gridfinity-layout-tool/commit/611f2570074ae064571a94515047d7c3e0734ece))
- **bin-designer:** preserve stacking lip wall in preview tessellation ([#782](https://github.com/andymai/gridfinity-layout-tool/issues/782)) ([c813a61](https://github.com/andymai/gridfinity-layout-tool/commit/c813a61c1e98c4d7174cd9b080433fe1b79d0980))

## [3.13.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.3...gridfinity-layout-tool-v3.13.4) (2026-02-17)

### Bug Fixes

- **bin-designer:** mobile UI fixes for touch targets, layout, and UX ([#774](https://github.com/andymai/gridfinity-layout-tool/issues/774)) ([19e8dfb](https://github.com/andymai/gridfinity-layout-tool/commit/19e8dfb805d7814c04d80f7b370a19f54e4d3d53))

## [3.13.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.2...gridfinity-layout-tool-v3.13.3) (2026-02-17)

### Bug Fixes

- **ci:** update PostHog source map upload inputs for v2 ([#772](https://github.com/andymai/gridfinity-layout-tool/issues/772)) ([aee03ee](https://github.com/andymai/gridfinity-layout-tool/commit/aee03eeadc22272004cdf8ae5baca74f922587ee))

## [3.13.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.1...gridfinity-layout-tool-v3.13.2) (2026-02-17)

### Bug Fixes

- 4 bugs found via systematic codebase audit (round 2) ([#767](https://github.com/andymai/gridfinity-layout-tool/issues/767)) ([6b538f3](https://github.com/andymai/gridfinity-layout-tool/commit/6b538f3ad4906c423495290037f33382a002ece1))
- widen return types to include LayoutLibraryLimitError ([#770](https://github.com/andymai/gridfinity-layout-tool/issues/770)) ([063c570](https://github.com/andymai/gridfinity-layout-tool/commit/063c5700b9839a8cc81d17e365382b5ef5c1ad7a))

## [3.13.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.13.0...gridfinity-layout-tool-v3.13.1) (2026-02-17)

### Bug Fixes

- 5 bugs found via systematic codebase audit with TDD ([#765](https://github.com/andymai/gridfinity-layout-tool/issues/765)) ([2458e69](https://github.com/andymai/gridfinity-layout-tool/commit/2458e69df0df642455439c9475c7e3587045a4a1))

## [3.13.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.12.5...gridfinity-layout-tool-v3.13.0) (2026-02-17)

### Features

- add face origin provenance pipeline (brepjs 8.3.0) ([#763](https://github.com/andymai/gridfinity-layout-tool/issues/763)) ([7fbc59a](https://github.com/andymai/gridfinity-layout-tool/commit/7fbc59ad171446dcbfa41e4f36b7091786a58fb5))

## [3.12.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.12.4...gridfinity-layout-tool-v3.12.5) (2026-02-17)

### Bug Fixes

- **lint:** resolve all 10 ESLint no-unnecessary-condition warnings ([#761](https://github.com/andymai/gridfinity-layout-tool/issues/761)) ([7b831f3](https://github.com/andymai/gridfinity-layout-tool/commit/7b831f3002c1fd4fbb8b4fa5e63db42e2607d16f))

## [3.12.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.12.3...gridfinity-layout-tool-v3.12.4) (2026-02-16)

### Bug Fixes

- **categories:** widen color picker popup to prevent squished layout ([#756](https://github.com/andymai/gridfinity-layout-tool/issues/756)) ([e3faa80](https://github.com/andymai/gridfinity-layout-tool/commit/e3faa80e20c88fbe9b81758bb3dadb72789d24e6))

## [3.12.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.12.2...gridfinity-layout-tool-v3.12.3) (2026-02-14)

### Bug Fixes

- **settings:** remove grid visuals settings and use defaults ([#753](https://github.com/andymai/gridfinity-layout-tool/issues/753)) ([ad1108c](https://github.com/andymai/gridfinity-layout-tool/commit/ad1108ce426b4bc5364f4a78913f9169a6f9a55a))

## [3.12.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.12.1...gridfinity-layout-tool-v3.12.2) (2026-02-14)

### Bug Fixes

- **settings:** stabilize modal height and add mobile fullscreen ([#751](https://github.com/andymai/gridfinity-layout-tool/issues/751)) ([221a463](https://github.com/andymai/gridfinity-layout-tool/commit/221a4634db52207face06f76073217b1555f6e73))

## [3.12.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.12.0...gridfinity-layout-tool-v3.12.1) (2026-02-14)

### Bug Fixes

- **build:** export formatDimension from shared utils ([e0fa499](https://github.com/andymai/gridfinity-layout-tool/commit/e0fa499d946bcd8f9eb4d86edba6d4a32cc54178))
- **mobile:** improve touch grid usability and polish mobile UX ([3066246](https://github.com/andymai/gridfinity-layout-tool/commit/3066246a58bb19d1dac29e38de2e48ee640d0969))

## [3.12.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.11.6...gridfinity-layout-tool-v3.12.0) (2026-02-14)

### Features

- **settings:** add Appearance tab with theme, accent, density, and grid controls ([#748](https://github.com/andymai/gridfinity-layout-tool/issues/748)) ([5cbce12](https://github.com/andymai/gridfinity-layout-tool/commit/5cbce12abd7917da9411ae6e760f7a02ee0f5450))

## [3.11.6](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.11.5...gridfinity-layout-tool-v3.11.6) (2026-02-13)

### Bug Fixes

- **types:** accept nullable activeLayoutId in resolveLayout ([#746](https://github.com/andymai/gridfinity-layout-tool/issues/746)) ([a6e462b](https://github.com/andymai/gridfinity-layout-tool/commit/a6e462be5ecec75f3ae4f35fe45d3d3cf94735d4))

## [3.11.5](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.11.4...gridfinity-layout-tool-v3.11.5) (2026-02-13)

### Bug Fixes

- **validation:** reject zero/negative dimensions in type guards ([#743](https://github.com/andymai/gridfinity-layout-tool/issues/743)) ([7124558](https://github.com/andymai/gridfinity-layout-tool/commit/7124558dd8a1e3f5cbb9a5288b9d2f340a9781dc))

## [3.11.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.11.3...gridfinity-layout-tool-v3.11.4) (2026-02-13)

### Bug Fixes

- **analytics:** prevent Infinity binsPerMinute in ML confidence scoring ([#741](https://github.com/andymai/gridfinity-layout-tool/issues/741)) ([203d768](https://github.com/andymai/gridfinity-layout-tool/commit/203d7688fa26b624729ce35d978db059ce4da1f8))

## [3.11.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.11.2...gridfinity-layout-tool-v3.11.3) (2026-02-13)

### Bug Fixes

- **api:** add missing allowOverwrite to report endpoint blob put ([#739](https://github.com/andymai/gridfinity-layout-tool/issues/739)) ([162b18e](https://github.com/andymai/gridfinity-layout-tool/commit/162b18e8e6d6e3fab4900fdb3e4f0c455b3232d0))

## [3.11.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.11.1...gridfinity-layout-tool-v3.11.2) (2026-02-13)

### Bug Fixes

- **grid-editor:** clamp fractional row/column coords to valid half-bin positions ([#737](https://github.com/andymai/gridfinity-layout-tool/issues/737)) ([f7fb02c](https://github.com/andymai/gridfinity-layout-tool/commit/f7fb02c43c479a196aef49c1ad250cc9b01756b1))

## [3.11.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.11.0...gridfinity-layout-tool-v3.11.1) (2026-02-13)

### Bug Fixes

- **feedback:** address review comments on sanitization and formatting ([#733](https://github.com/andymai/gridfinity-layout-tool/issues/733)) ([e35bf3c](https://github.com/andymai/gridfinity-layout-tool/commit/e35bf3c8451c6c3ae5ff745e188f4f1a03146e9d))

## [3.11.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.10.0...gridfinity-layout-tool-v3.11.0) (2026-02-13)

### Features

- **feedback:** llm-enriched issue creation with priority and duplicate detection ([#731](https://github.com/andymai/gridfinity-layout-tool/issues/731)) ([cd4ea84](https://github.com/andymai/gridfinity-layout-tool/commit/cd4ea847ec07988a59d57b991b6aa9b484317301))

## [3.10.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.9.2...gridfinity-layout-tool-v3.10.0) (2026-02-13)

### Features

- add feedback UI with GitHub Issue creation ([#722](https://github.com/andymai/gridfinity-layout-tool/issues/722)) ([707580d](https://github.com/andymai/gridfinity-layout-tool/commit/707580d0f748adc2d1f81d6cc4ceaec89cd7a6a4))

## [3.9.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.9.1...gridfinity-layout-tool-v3.9.2) (2026-02-13)

### Bug Fixes

- snap staging drag to nearest valid position to prevent flickering ([#719](https://github.com/andymai/gridfinity-layout-tool/issues/719)) ([5bb4bb0](https://github.com/andymai/gridfinity-layout-tool/commit/5bb4bb0df8afc164b514b8ccc3628e8ea8d8d0df))

## [3.9.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.9.0...gridfinity-layout-tool-v3.9.1) (2026-02-13)

### Bug Fixes

- hide SEO fallback content flash on page load ([#714](https://github.com/andymai/gridfinity-layout-tool/issues/714)) ([b278ded](https://github.com/andymai/gridfinity-layout-tool/commit/b278ded69e84ebec1d455c15a8b102c6509c63c9))

## [3.9.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.8.0...gridfinity-layout-tool-v3.9.0) (2026-02-12)

### Features

- add scoop and funnel wall cutout shapes ([523439e](https://github.com/andymai/gridfinity-layout-tool/commit/523439e651483dba11153a326ec167e25b7c0196))
- add wall cutout feature to bin designer ([#707](https://github.com/andymai/gridfinity-layout-tool/issues/707)) ([8675067](https://github.com/andymai/gridfinity-layout-tool/commit/86750678196951e561d02a4d615c49fccc727ae0))

## [3.8.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.7.1...gridfinity-layout-tool-v3.8.0) (2026-02-12)

### Features

- add ruler measurement tool to cutout editor ([#706](https://github.com/andymai/gridfinity-layout-tool/issues/706)) ([31e9d0d](https://github.com/andymai/gridfinity-layout-tool/commit/31e9d0d9bef8c4da04c70f4c8688409416fea559))

## [3.7.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.7.0...gridfinity-layout-tool-v3.7.1) (2026-02-12)

### Bug Fixes

- prevent WASM memory access crashes from degenerate geometry ([#703](https://github.com/andymai/gridfinity-layout-tool/issues/703)) ([0e93d1e](https://github.com/andymai/gridfinity-layout-tool/commit/0e93d1ef1150feec935c9927c5ad3f9442d2139f))

### Performance

- use brepjs composeTransforms for wall pattern generation ([#702](https://github.com/andymai/gridfinity-layout-tool/issues/702)) ([dbaa95c](https://github.com/andymai/gridfinity-layout-tool/commit/dbaa95c7a0be75c6cfcfb2150551648b2f7eacf6))

## [3.7.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.6.2...gridfinity-layout-tool-v3.7.0) (2026-02-12)

### Features

- add pen tool for freeform path cutouts ([#685](https://github.com/andymai/gridfinity-layout-tool/issues/685)) ([ca16505](https://github.com/andymai/gridfinity-layout-tool/commit/ca165058dc21634cad4e1358388f2500be97020f))

## [3.6.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.6.1...gridfinity-layout-tool-v3.6.2) (2026-02-12)

### Bug Fixes

- prevent interior controls from being overwritten by event bubbling ([#698](https://github.com/andymai/gridfinity-layout-tool/issues/698)) ([d3b3e81](https://github.com/andymai/gridfinity-layout-tool/commit/d3b3e81aeef327d6e8977e495c949bd3ff1df58e))

## [3.6.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.6.0...gridfinity-layout-tool-v3.6.1) (2026-02-11)

### Bug Fixes

- resolve all test failures after ESLint lint fix PR ([#695](https://github.com/andymai/gridfinity-layout-tool/issues/695)) ([#696](https://github.com/andymai/gridfinity-layout-tool/issues/696)) ([524994a](https://github.com/andymai/gridfinity-layout-tool/commit/524994a6f36a907f2439b63505493e476631e650))

## [3.6.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.5.3...gridfinity-layout-tool-v3.6.0) (2026-02-11)

### Features

- add constraint resolution engine for bin designer ([#693](https://github.com/andymai/gridfinity-layout-tool/issues/693)) ([053273e](https://github.com/andymai/gridfinity-layout-tool/commit/053273e59fc27ef4a93737bd7073447d49fcf1d0))

## [3.5.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.5.2...gridfinity-layout-tool-v3.5.3) (2026-02-11)

### Bug Fixes

- reset floating inspector position lock on hide/selection change ([#691](https://github.com/andymai/gridfinity-layout-tool/issues/691)) ([da46a36](https://github.com/andymai/gridfinity-layout-tool/commit/da46a36fdb6c15dfe7f62a9e06f103c694eb39a4))

## [3.5.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.5.1...gridfinity-layout-tool-v3.5.2) (2026-02-11)

### Bug Fixes

- prevent floating inspector panel jitter during slider interaction ([#689](https://github.com/andymai/gridfinity-layout-tool/issues/689)) ([6d7d711](https://github.com/andymai/gridfinity-layout-tool/commit/6d7d7111f799471736b4a43b68eaf6833ea02a15))

## [3.5.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.5.0...gridfinity-layout-tool-v3.5.1) (2026-02-11)

### Performance

- optimize bin designer generation pipeline ([#686](https://github.com/andymai/gridfinity-layout-tool/issues/686)) ([fc3bfb8](https://github.com/andymai/gridfinity-layout-tool/commit/fc3bfb85513e640cac9117d339e1e5c4e093afe1))

## [3.5.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.4.1...gridfinity-layout-tool-v3.5.0) (2026-02-11)

### Features

- add multi-format export (STL / STEP / 3MF) to bin designer ([#683](https://github.com/andymai/gridfinity-layout-tool/issues/683)) ([7f62eae](https://github.com/andymai/gridfinity-layout-tool/commit/7f62eae34f85311bc6f84955b4020344e6596c16))

## [3.4.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.4.0...gridfinity-layout-tool-v3.4.1) (2026-02-11)

### Bug Fixes

- resolve pinched scoop at merged cutout junctions ([#681](https://github.com/andymai/gridfinity-layout-tool/issues/681)) ([792fbf3](https://github.com/andymai/gridfinity-layout-tool/commit/792fbf3a229eb4ce73b40e6ab61356536ffd4a3f))

## [3.4.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.3.0...gridfinity-layout-tool-v3.4.0) (2026-02-11)

### Features

- improve auto scoop radius with height-aware formula and resolved display ([#671](https://github.com/andymai/gridfinity-layout-tool/issues/671)) ([7ba7847](https://github.com/andymai/gridfinity-layout-tool/commit/7ba78477bfc60d099c0bcfacd77ac241e51fa887))

## [3.3.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.2.3...gridfinity-layout-tool-v3.3.0) (2026-02-11)

### Features

- finger scoop with stacking lip alignment ([#668](https://github.com/andymai/gridfinity-layout-tool/issues/668)) ([cf4cdcc](https://github.com/andymai/gridfinity-layout-tool/commit/cf4cdcc5ae8010546862a9ef53e7d4ad2f18da43))

## [3.2.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.2.2...gridfinity-layout-tool-v3.2.3) (2026-02-10)

### Bug Fixes

- align Select, Stepper, Toast sizing to match production and add visual regression tests ([#666](https://github.com/andymai/gridfinity-layout-tool/issues/666)) ([2ceddbe](https://github.com/andymai/gridfinity-layout-tool/commit/2ceddbe712b2dd124d2f3e4c4df6e06313efb064))

## [3.2.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.2.1...gridfinity-layout-tool-v3.2.2) (2026-02-10)

### Bug Fixes

- align Button, Input, Checkbox, Toast, Dialog sizing to match production ([#664](https://github.com/andymai/gridfinity-layout-tool/issues/664)) ([807b70c](https://github.com/andymai/gridfinity-layout-tool/commit/807b70ce91ae86d99fcc4a18994f7bd59400e78c))

## [3.2.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.2.0...gridfinity-layout-tool-v3.2.1) (2026-02-10)

### Bug Fixes

- align design system sizing to match production components ([#662](https://github.com/andymai/gridfinity-layout-tool/issues/662)) ([a1aa1d5](https://github.com/andymai/gridfinity-layout-tool/commit/a1aa1d59e12d2864f330ed83ad47ec8dd24ca6d0))

## [3.2.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.1.0...gridfinity-layout-tool-v3.2.0) (2026-02-09)

### Features

- add half sockets option for bins ([#659](https://github.com/andymai/gridfinity-layout-tool/issues/659)) ([1973458](https://github.com/andymai/gridfinity-layout-tool/commit/19734585b9e6e12f46a0d97b09da83ad3f3ca105))

## [3.1.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.0.2...gridfinity-layout-tool-v3.1.0) (2026-02-09)

### Features

- remove vercel speed insights ([#652](https://github.com/andymai/gridfinity-layout-tool/issues/652)) ([3a02938](https://github.com/andymai/gridfinity-layout-tool/commit/3a0293853dadaabfeb115169f4ad211ebbe2b5a6))

## [3.0.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.0.1...gridfinity-layout-tool-v3.0.2) (2026-02-09)

### Bug Fixes

- handle legacy bin designer designs missing compartments field ([#650](https://github.com/andymai/gridfinity-layout-tool/issues/650)) ([392dacd](https://github.com/andymai/gridfinity-layout-tool/commit/392dacd8a32c8748334d9a9f5afd22bf7680c738))

## [3.0.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v3.0.0...gridfinity-layout-tool-v3.0.1) (2026-02-08)

### Bug Fixes

- adjust coverage thresholds to realistic achievable levels ([#648](https://github.com/andymai/gridfinity-layout-tool/issues/648)) ([49d0d13](https://github.com/andymai/gridfinity-layout-tool/commit/49d0d1318105142c6fd7f2b8805818fb0ab556b2))

## [3.0.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.30.0...gridfinity-layout-tool-v3.0.0) (2026-02-08)

### ⚠ BREAKING CHANGES

- topOffset is now a global setting in cutoutConfig, not per-cutout

### Features

- add shape cutouts for solid bins in bin designer ([#629](https://github.com/andymai/gridfinity-layout-tool/issues/629)) ([f5fb107](https://github.com/andymai/gridfinity-layout-tool/commit/f5fb107a0f9a8e888f6dee004dfe8b5bd1c378f2))

## [2.30.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.29.0...gridfinity-layout-tool-v2.30.0) (2026-02-06)

### Features

- add AbortSignal cancellation for mid-operation generation abort ([#640](https://github.com/andymai/gridfinity-layout-tool/issues/640)) ([ac1cb55](https://github.com/andymai/gridfinity-layout-tool/commit/ac1cb550102caf3855985848a286fa7f40e0f242))

## [2.29.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.28.0...gridfinity-layout-tool-v2.29.0) (2026-02-06)

### Features

- indexed mesh wire format ([#639](https://github.com/andymai/gridfinity-layout-tool/issues/639)) ([17de936](https://github.com/andymai/gridfinity-layout-tool/commit/17de9363f10b44ce9516ef2ea9739be867a1b780))

## [2.28.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.27.1...gridfinity-layout-tool-v2.28.0) (2026-02-05)

### Features

- auto-enable half-bin mode on fractional grid input ([#634](https://github.com/andymai/gridfinity-layout-tool/issues/634)) ([908cc5b](https://github.com/andymai/gridfinity-layout-tool/commit/908cc5bee1649ebb9f6f86769c158808284b58ac))

### Bug Fixes

- widen onRemediate prop type to accept sync callbacks ([#637](https://github.com/andymai/gridfinity-layout-tool/issues/637)) ([df0ece3](https://github.com/andymai/gridfinity-layout-tool/commit/df0ece38a421326c5515ce67c2314f424a754d29))

## [2.27.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.27.0...gridfinity-layout-tool-v2.27.1) (2026-02-05)

### Bug Fixes

- allow clicking export file name to edit it directly ([#632](https://github.com/andymai/gridfinity-layout-tool/issues/632)) ([4d99a1b](https://github.com/andymai/gridfinity-layout-tool/commit/4d99a1b16673337abd28b45535ddc314fc5d42c3))

## [2.27.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.26.0...gridfinity-layout-tool-v2.27.0) (2026-02-05)

### Features

- increase max bin dimensions from 8x8 to 16x16 ([#630](https://github.com/andymai/gridfinity-layout-tool/issues/630)) ([06b4a1a](https://github.com/andymai/gridfinity-layout-tool/commit/06b4a1ac55d9943c64ff6d9d5977c934c8715058))

## [2.26.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.25.0...gridfinity-layout-tool-v2.26.0) (2026-02-05)

### Features

- remove expanded bin list modal feature ([bfa0c08](https://github.com/andymai/gridfinity-layout-tool/commit/bfa0c0859b8fbff573e7ec1f17d53e3c537b7f92))
- remove expanded bin list modal feature ([#626](https://github.com/andymai/gridfinity-layout-tool/issues/626)) ([1c1a321](https://github.com/andymai/gridfinity-layout-tool/commit/1c1a321158b543e40435c386407525a73f83f375))

### Bug Fixes

- pass gridUnitMm and categories to mobile TSV export ([6d86076](https://github.com/andymai/gridfinity-layout-tool/commit/6d86076a26ce58bc42cd7b4b33cd6c11caa68baa))

## [2.25.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.24.0...gridfinity-layout-tool-v2.25.0) (2026-02-05)

### Features

- add solid parameter to BaseConfig for future cutouts support ([#624](https://github.com/andymai/gridfinity-layout-tool/issues/624)) ([9a9ecad](https://github.com/andymai/gridfinity-layout-tool/commit/9a9ecade822cf58ff8087c93898bc2b89a02d77a))

## [2.24.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.23.0...gridfinity-layout-tool-v2.24.0) (2026-02-05)

### Features

- add flat floor (no socket) base option to bin designer ([#621](https://github.com/andymai/gridfinity-layout-tool/issues/621)) ([f3bdaa6](https://github.com/andymai/gridfinity-layout-tool/commit/f3bdaa6e80d5e4a4ef3640109e4a31e7f8add50e))

## [2.23.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.22.1...gridfinity-layout-tool-v2.23.0) (2026-02-04)

### Features

- add design system with CVA-based component architecture ([#618](https://github.com/andymai/gridfinity-layout-tool/issues/618)) ([91ae9a3](https://github.com/andymai/gridfinity-layout-tool/commit/91ae9a3c2619dab3bf178686eefbb43772e66668))

## [2.22.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.22.0...gridfinity-layout-tool-v2.22.1) (2026-02-04)

### Bug Fixes

- inset focus rings, pattern registry fallback, and honeycomb icon ([#616](https://github.com/andymai/gridfinity-layout-tool/issues/616)) ([01bcd00](https://github.com/andymai/gridfinity-layout-tool/commit/01bcd0049799c16d613c0e7e04901f43f75f9b13))

## [2.22.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.21.2...gridfinity-layout-tool-v2.22.0) (2026-02-04)

### Features

- **bin-designer:** pattern registry architecture and dropdown UI ([#614](https://github.com/andymai/gridfinity-layout-tool/issues/614)) ([d68158b](https://github.com/andymai/gridfinity-layout-tool/commit/d68158b1f37aed1e858418f0fa9ac5ae6b7e11e5))

## [2.21.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.21.1...gridfinity-layout-tool-v2.21.2) (2026-02-04)

### Performance

- optimize 3D preview rendering and grid computations ([#612](https://github.com/andymai/gridfinity-layout-tool/issues/612)) ([f1c0e63](https://github.com/andymai/gridfinity-layout-tool/commit/f1c0e63dd7d10e644283b094a8af915d08d0c4ea))

## [2.21.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.21.0...gridfinity-layout-tool-v2.21.1) (2026-02-04)

### Bug Fixes

- **build:** resolve npm vulnerabilities and build warnings ([#608](https://github.com/andymai/gridfinity-layout-tool/issues/608)) ([e01c9b5](https://github.com/andymai/gridfinity-layout-tool/commit/e01c9b589699d4ae8aefbb9e162273ed0992f067))

## [2.21.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.20.1...gridfinity-layout-tool-v2.21.0) (2026-02-04)

### Features

- **generation:** rotate honeycomb hex cutouts to pointy-top orientation ([#606](https://github.com/andymai/gridfinity-layout-tool/issues/606)) ([de4a067](https://github.com/andymai/gridfinity-layout-tool/commit/de4a067183884f9ab1a8df674759668d660fa740))

## [2.20.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.20.0...gridfinity-layout-tool-v2.20.1) (2026-02-04)

### Bug Fixes

- **generation:** add mainScriptUrlOrBlob for threaded WASM module resolution ([#604](https://github.com/andymai/gridfinity-layout-tool/issues/604)) ([cc29444](https://github.com/andymai/gridfinity-layout-tool/commit/cc294444ef52a795a982a6ae02f607a306a244a6))

## [2.20.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.19.0...gridfinity-layout-tool-v2.20.0) (2026-02-04)

### Features

- **generation:** upgrade to brepjs 4.0.3 with minification-safe isShape3D ([7b540d8](https://github.com/andymai/gridfinity-layout-tool/commit/7b540d8389a5aee713596ddd1fcd12b4da199572))

## [2.19.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.18.4...gridfinity-layout-tool-v2.19.0) (2026-02-03)

### Features

- **generation:** add multi-threaded WASM support for OpenCascade ([#600](https://github.com/andymai/gridfinity-layout-tool/issues/600)) ([0a3487b](https://github.com/andymai/gridfinity-layout-tool/commit/0a3487bb9acbd65a7967c164b78041a368780354))

## [2.18.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.18.3...gridfinity-layout-tool-v2.18.4) (2026-02-03)

### Bug Fixes

- patch undici security vulnerabilities in @vercel/node ([#598](https://github.com/andymai/gridfinity-layout-tool/issues/598)) ([f254646](https://github.com/andymai/gridfinity-layout-tool/commit/f2546466675e6b36fae3eb334b7a80be13033055))

## [2.18.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.18.2...gridfinity-layout-tool-v2.18.3) (2026-02-03)

### Bug Fixes

- honeycomb wall pattern for 3u bins ([#595](https://github.com/andymai/gridfinity-layout-tool/issues/595)) ([0c80a95](https://github.com/andymai/gridfinity-layout-tool/commit/0c80a958f62922d886059c0bbeeb35f4fcfc8aae))

## [2.18.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.18.1...gridfinity-layout-tool-v2.18.2) (2026-02-03)

### Bug Fixes

- **deps:** update brepjs to v2 and fix undici peer dependency ([89fd031](https://github.com/andymai/gridfinity-layout-tool/commit/89fd031541f32eacc1a0a55a9c7ee74f41078578))

## [2.18.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.18.0...gridfinity-layout-tool-v2.18.1) (2026-02-03)

### Bug Fixes

- code review cleanup - memory leaks and error handling ([#592](https://github.com/andymai/gridfinity-layout-tool/issues/592)) ([d9ecfd4](https://github.com/andymai/gridfinity-layout-tool/commit/d9ecfd4227f2ecc5fee2a70ce6e9e86bc82f4d66))

## [2.18.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.17.0...gridfinity-layout-tool-v2.18.0) (2026-02-03)

### Features

- add honeycomb wall cutouts to bin designer ([#589](https://github.com/andymai/gridfinity-layout-tool/issues/589)) ([b5fe8a2](https://github.com/andymai/gridfinity-layout-tool/commit/b5fe8a2a2144eb60e3716b080c9c3759b6ec23c6))
- split export for oversized bins in Bin Designer ([#582](https://github.com/andymai/gridfinity-layout-tool/issues/582)) ([0283639](https://github.com/andymai/gridfinity-layout-tool/commit/028363925ff3e93581a7e5eb3e7f9633ca3de0cc))

### Performance

- cache assembled shell (base + box + lip) across generation calls ([#581](https://github.com/andymai/gridfinity-layout-tool/issues/581)) ([966d6b2](https://github.com/andymai/gridfinity-layout-tool/commit/966d6b2cb9f6aec0465ae604f5c11271d0bc0e5b))
- cache intermediate shapes across generation calls ([#580](https://github.com/andymai/gridfinity-layout-tool/issues/580)) ([ac6bdfb](https://github.com/andymai/gridfinity-layout-tool/commit/ac6bdfb52df256ff6a34aff42e130f1b2069e276))

## [2.17.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.16.0...gridfinity-layout-tool-v2.17.0) (2026-02-01)

### Features

- improve print time/filament estimates with enhanced volume calc and user settings ([#573](https://github.com/andymai/gridfinity-layout-tool/issues/573)) ([6ed6c13](https://github.com/andymai/gridfinity-layout-tool/commit/6ed6c13eb5c139644188afedc134269374058143))

## [2.16.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.15.1...gridfinity-layout-tool-v2.16.0) (2026-02-01)

### Features

- add i18n untranslated values check and translate ~1,200 locale strings ([#571](https://github.com/andymai/gridfinity-layout-tool/issues/571)) ([78407b4](https://github.com/andymai/gridfinity-layout-tool/commit/78407b4de0ff9eaef4b55d97c67369891b20f2bb))

## [2.15.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.15.0...gridfinity-layout-tool-v2.15.1) (2026-01-31)

### Bug Fixes

- shorten divider length to prevent bowing and align lip with gridfinity spec ([e55dc1c](https://github.com/andymai/gridfinity-layout-tool/commit/e55dc1c4666c5e4b0dd3da2cf0a7c612cd6bbba5))
- shorten divider length to prevent bowing, align lip with gridfinity spec ([#569](https://github.com/andymai/gridfinity-layout-tool/issues/569)) ([002d1c5](https://github.com/andymai/gridfinity-layout-tool/commit/002d1c5dd563d5a4ba1b1f47d7dfdadf8590e936))

## [2.15.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.14.1...gridfinity-layout-tool-v2.15.0) (2026-01-31)

### Features

- add branded ID types for compile-time type safety ([7918752](https://github.com/andymai/gridfinity-layout-tool/commit/791875291220fefb0301caa6ab953a8356dc0dcf))
- branded ID types for compile-time type safety ([#567](https://github.com/andymai/gridfinity-layout-tool/issues/567)) ([cee698c](https://github.com/andymai/gridfinity-layout-tool/commit/cee698ca3ba0e6020b6c2e6d64f0e3b879a3932f))

## [2.14.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.14.0...gridfinity-layout-tool-v2.14.1) (2026-01-31)

### Bug Fixes

- resolve ESLint errors and add missing tests ([#563](https://github.com/andymai/gridfinity-layout-tool/issues/563)) ([485f776](https://github.com/andymai/gridfinity-layout-tool/commit/485f776c0e2cd4ffc7ae20189e8d51c9c267f472))

## [2.14.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.13.1...gridfinity-layout-tool-v2.14.0) (2026-01-31)

### Features

- **seo:** dynamic meta tags + server-side bot OG injection ([#559](https://github.com/andymai/gridfinity-layout-tool/issues/559)) ([f765bdb](https://github.com/andymai/gridfinity-layout-tool/commit/f765bdb5f6e59b41472df350ebb8ec59a25b6cd1))

## [2.13.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.13.0...gridfinity-layout-tool-v2.13.1) (2026-01-31)

### Bug Fixes

- **seo:** shorten meta descriptions to 100-130 characters ([#556](https://github.com/andymai/gridfinity-layout-tool/issues/556)) ([8cba243](https://github.com/andymai/gridfinity-layout-tool/commit/8cba2432429538042cb7822a82431db57f970033))

## [2.13.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.12.0...gridfinity-layout-tool-v2.13.0) (2026-01-31)

### Features

- prefetch lazy-loaded chunks during browser idle time ([#553](https://github.com/andymai/gridfinity-layout-tool/issues/553)) ([fcf2790](https://github.com/andymai/gridfinity-layout-tool/commit/fcf279085bd877e8e1b265fc22dc4fd7c8869342))

## [2.12.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.11.1...gridfinity-layout-tool-v2.12.0) (2026-01-31)

### Features

- **i18n:** localize bin designer loading messages ([#551](https://github.com/andymai/gridfinity-layout-tool/issues/551)) ([83364ea](https://github.com/andymai/gridfinity-layout-tool/commit/83364ea05e860b7e4f9a3636295e73fd9b2cba88))

## [2.11.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.11.0...gridfinity-layout-tool-v2.11.1) (2026-01-31)

### Bug Fixes

- bin designer UI fixes and remove JSON export from export modal ([#548](https://github.com/andymai/gridfinity-layout-tool/issues/548)) ([9bf5a89](https://github.com/andymai/gridfinity-layout-tool/commit/9bf5a8986f74dedf06198b610fc0aebc8a09dee4))

## [2.11.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.10.1...gridfinity-layout-tool-v2.11.0) (2026-01-31)

### Features

- improve divider export with descriptive filenames ([fd78b59](https://github.com/andymai/gridfinity-layout-tool/commit/fd78b5931edc64e8b3ac1790b12b72a5db1399df))
- show disabled label tabs with explanation instead of hiding ([72b3779](https://github.com/andymai/gridfinity-layout-tool/commit/72b3779048b3da4cc7829111a71fd212e5ade6cb))
- slotted bin style with removable dividers and reference preview ([52fa740](https://github.com/andymai/gridfinity-layout-tool/commit/52fa740c708817c0a8116810835032daa7bd36be))

### Bug Fixes

- address PR review comments ([ef7e21b](https://github.com/andymai/gridfinity-layout-tool/commit/ef7e21b288d863559085f70e7aa08f64c58911e2))
- divider height stepper stuck after decreasing from auto ([36815f9](https://github.com/andymai/gridfinity-layout-tool/commit/36815f922bfff88e0e4250411b9ff5c928eaa717))
- make direction toggle compact and inline ([2f4cc14](https://github.com/andymai/gridfinity-layout-tool/commit/2f4cc14c245f54067ee0b2e643e56cb3e69467f2))
- orient divider STL flat for FDM printing ([7cfb643](https://github.com/andymai/gridfinity-layout-tool/commit/7cfb643f8a44475eb48aa6aad2050096d62fad6b))
- rename slot spacing to compartment width for clarity ([1cf2b3b](https://github.com/andymai/gridfinity-layout-tool/commit/1cf2b3b328cb9b014b776682b1d2149b95913178))
- start wall slot cuts at floor surface, not socket interface ([d006f59](https://github.com/andymai/gridfinity-layout-tool/commit/d006f59c8a1ec28c66e397a2f851987040110bff))

## [2.10.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.10.0...gridfinity-layout-tool-v2.10.1) (2026-01-31)

### Bug Fixes

- add explicit permissions to release workflow ([#544](https://github.com/andymai/gridfinity-layout-tool/issues/544)) ([b62ed09](https://github.com/andymai/gridfinity-layout-tool/commit/b62ed0911f232520619056f0fec7d6a9e8470b00))

## [2.10.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.9.0...gridfinity-layout-tool-v2.10.0) (2026-01-31)

### Features

- add unused i18n key detection script ([#541](https://github.com/andymai/gridfinity-layout-tool/issues/541)) ([94a706b](https://github.com/andymai/gridfinity-layout-tool/commit/94a706ba74e6a55610297c37e7a78349dad7fe92))

## [2.9.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.8.0...gridfinity-layout-tool-v2.9.0) (2026-01-31)

### Features

- rename Grid Editor to Grid Planner and localize help modal ([#538](https://github.com/andymai/gridfinity-layout-tool/issues/538)) ([34e8484](https://github.com/andymai/gridfinity-layout-tool/commit/34e848446af3e3e2a655458df6b699c959f80e04))

## [2.8.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.7.1...gridfinity-layout-tool-v2.8.0) (2026-01-31)

### Features

- label tab support style and ghost previews ([#534](https://github.com/andymai/gridfinity-layout-tool/issues/534)) ([9a42fbe](https://github.com/andymai/gridfinity-layout-tool/commit/9a42fbe88bedc8dea567abb87a7f43beb44bd2a3))

## [2.7.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.7.0...gridfinity-layout-tool-v2.7.1) (2026-01-31)

### Bug Fixes

- tighten component structure hook regex and folder rule ([#529](https://github.com/andymai/gridfinity-layout-tool/issues/529)) ([6073aa8](https://github.com/andymai/gridfinity-layout-tool/commit/6073aa834f3cc044e39174afc65b9236627d3fc6))

## [2.7.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.6.0...gridfinity-layout-tool-v2.7.0) (2026-01-31)

### Features

- redesign Settings Modal with tabbed navigation ([#530](https://github.com/andymai/gridfinity-layout-tool/issues/530)) ([2a98a33](https://github.com/andymai/gridfinity-layout-tool/commit/2a98a333ec7bee54ab2193078bfc8830673ba911))

## [2.6.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.5.0...gridfinity-layout-tool-v2.6.0) (2026-01-31)

### Features

- add label tab style choice (bracket/solid) and redesign panel ([#531](https://github.com/andymai/gridfinity-layout-tool/issues/531)) ([2d8aa6d](https://github.com/andymai/gridfinity-layout-tool/commit/2d8aa6d09b5a86fab594fa290d59c231ecc50475))

## [2.5.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.4.0...gridfinity-layout-tool-v2.5.0) (2026-01-30)

### Features

- add Norwegian Bokmål (nb) localization ([#525](https://github.com/andymai/gridfinity-layout-tool/issues/525)) ([13c45c3](https://github.com/andymai/gridfinity-layout-tool/commit/13c45c3f2b2baf5bb533e02191a264df59b5d2c0))

## [2.4.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.3.1...gridfinity-layout-tool-v2.4.0) (2026-01-30)

### Features

- add GitHub star link to header, sidebar, and mobile views ([#523](https://github.com/andymai/gridfinity-layout-tool/issues/523)) ([6372be5](https://github.com/andymai/gridfinity-layout-tool/commit/6372be52f630e2c0fc5abaf3b164062946968bdb))

## [2.3.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.3.0...gridfinity-layout-tool-v2.3.1) (2026-01-30)

### Bug Fixes

- remove mobile ToolSwitcher and prevent 3D toggle zoom reset ([#521](https://github.com/andymai/gridfinity-layout-tool/issues/521)) ([04ef45b](https://github.com/andymai/gridfinity-layout-tool/commit/04ef45b60731af2be9726aae7bec65160e3e7988))

## [2.3.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.2.0...gridfinity-layout-tool-v2.3.0) (2026-01-30)

### Features

- enrich PostHog tracking with context, failure, and discovery events ([#517](https://github.com/andymai/gridfinity-layout-tool/issues/517)) ([d617109](https://github.com/andymai/gridfinity-layout-tool/commit/d61710977054fc8ea77f3d87bd0fc5305a50367c))

## [2.2.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.1.0...gridfinity-layout-tool-v2.2.0) (2026-01-30)

### Features

- add first-visit onboarding welcome flow ([#516](https://github.com/andymai/gridfinity-layout-tool/issues/516)) ([ce8307f](https://github.com/andymai/gridfinity-layout-tool/commit/ce8307f70e76f3412b5249e9ee5fd995c286bd56))

## [2.1.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.0.4...gridfinity-layout-tool-v2.1.0) (2026-01-30)

### Features

- support single-click bin placement in paint mode ([#512](https://github.com/andymai/gridfinity-layout-tool/issues/512)) ([e6de3b4](https://github.com/andymai/gridfinity-layout-tool/commit/e6de3b4a7db9b82e03f8eff6a799f00acf7baf8a))

### Bug Fixes

- **ci:** use GITHUB_TOKEN for release PR auto-approve ([#515](https://github.com/andymai/gridfinity-layout-tool/issues/515)) ([feb2bf5](https://github.com/andymai/gridfinity-layout-tool/commit/feb2bf5da5fbee14ce32b0f3526b248d23307b0a))
- enforce minimum 2u bin height in inspector ([#513](https://github.com/andymai/gridfinity-layout-tool/issues/513)) ([fe47b23](https://github.com/andymai/gridfinity-layout-tool/commit/fe47b232f1b5b987b3209b537f087c181c7bf00b))
- use app token for release-please to trigger CI on release PRs ([#506](https://github.com/andymai/gridfinity-layout-tool/issues/506)) ([61c0de2](https://github.com/andymai/gridfinity-layout-tool/commit/61c0de2853002d7379ffd98edcb600ef3d732c22))

## [2.0.4](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.0.3...gridfinity-layout-tool-v2.0.4) (2026-01-30)

### Bug Fixes

- use app token and squash merge for release-please auto-merge ([#504](https://github.com/andymai/gridfinity-layout-tool/issues/504)) ([6c93d67](https://github.com/andymai/gridfinity-layout-tool/commit/6c93d675d41b6c95ff7b0436e7df58e631b2d634))

## [2.0.3](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.0.2...gridfinity-layout-tool-v2.0.3) (2026-01-30)

### Bug Fixes

- expand component structure hook to all components/ dirs ([#499](https://github.com/andymai/gridfinity-layout-tool/issues/499)) ([c9dc1fc](https://github.com/andymai/gridfinity-layout-tool/commit/c9dc1fc9bee2280d3938a8a056f674f786920f51))

## [2.0.2](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.0.1...gridfinity-layout-tool-v2.0.2) (2026-01-29)

### Bug Fixes

- auto-approve release-please PRs via GitHub App token ([#493](https://github.com/andymai/gridfinity-layout-tool/issues/493)) ([f5e404b](https://github.com/andymai/gridfinity-layout-tool/commit/f5e404b19b76c4e92e332b5b38b28aae15556155))

## [2.0.1](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v2.0.0...gridfinity-layout-tool-v2.0.1) (2026-01-29)

### Bug Fixes

- resolve code scanning alerts ([#492](https://github.com/andymai/gridfinity-layout-tool/issues/492)) ([e2d0441](https://github.com/andymai/gridfinity-layout-tool/commit/e2d0441d4f4f59294236accb32bfcad9a4bcc129))

## [2.0.0](https://github.com/andymai/gridfinity-layout-tool/compare/gridfinity-layout-tool-v1.21.0...gridfinity-layout-tool-v2.0.0) (2026-01-29)

### ⚠ BREAKING CHANGES

- All store mutations now return Result<T, E>

### Features

- add adaptive label system to staging bins ([81e79bf](https://github.com/andymai/gridfinity-layout-tool/commit/81e79bfa5bad1a96a1202ac8c0b50d0ed2d834be))
- add adaptive label system to staging bins ([895be4a](https://github.com/andymai/gridfinity-layout-tool/commit/895be4a201a4b660d12203a84f11b999c6d6a267))
- add Alt+drag to duplicate bins ([838901d](https://github.com/andymai/gridfinity-layout-tool/commit/838901db6ebc9bfbaf8922d28e92bb1b2f4cc86f))
- add Alt+drag to duplicate bins ([00939c1](https://github.com/andymai/gridfinity-layout-tool/commit/00939c19ef1e1472e2d6708dac28a2dafbee86bd))
- add banana for scale in 3D preview ([#476](https://github.com/andymai/gridfinity-layout-tool/issues/476)) ([ec08c32](https://github.com/andymai/gridfinity-layout-tool/commit/ec08c32635f58170e00df35944722bfeba8e610f))
- add bin design JSON import/export and layout design embedding ([#465](https://github.com/andymai/gridfinity-layout-tool/issues/465)) ([d3ed843](https://github.com/andymai/gridfinity-layout-tool/commit/d3ed84334a671588220db9744822d4a2de6ff5a9))
- add centralized test utilities for improved isolation ([fdb0657](https://github.com/andymai/gridfinity-layout-tool/commit/fdb0657cf8ff00692d663f3575ec77ee9627bc45))
- add Claude Code configuration with code-simplifier agent ([#455](https://github.com/andymai/gridfinity-layout-tool/issues/455)) ([92d28a4](https://github.com/andymai/gridfinity-layout-tool/commit/92d28a49e7a40fab74ebf70cfba85ea2c60531be))
- add Claude Code hooks for pre-PR quality checks ([#226](https://github.com/andymai/gridfinity-layout-tool/issues/226)) ([2d080b0](https://github.com/andymai/gridfinity-layout-tool/commit/2d080b0ec795145bbcf994e2764ddf25476b60ff))
- add cloud sharing to mobile and improve share UX ([9607eff](https://github.com/andymai/gridfinity-layout-tool/commit/9607efffba6864f3ace2d771322be2d950106695))
- add cloud sharing to mobile and improve share UX ([e4e743e](https://github.com/andymai/gridfinity-layout-tool/commit/e4e743ee98d8de790538f91604a10f61304c160a))
- add code quality hooks and fix detected issues ([#412](https://github.com/andymai/gridfinity-layout-tool/issues/412)) ([f71b33e](https://github.com/andymai/gridfinity-layout-tool/commit/f71b33ee451096564d4e6f87386828d0586110e7))
- add collapsible panels and compact inspector controls ([5a5580f](https://github.com/andymai/gridfinity-layout-tool/commit/5a5580f9203610daa3fe6c1b8a300182ccda1fc3))
- add command palette for action discovery (⌘K / Ctrl+K) ([#385](https://github.com/andymai/gridfinity-layout-tool/issues/385)) ([0dea030](https://github.com/andymai/gridfinity-layout-tool/commit/0dea030216098786223c3bdd687c8702930602f5))
- add configurable fractional edge positions ([01a3d6d](https://github.com/andymai/gridfinity-layout-tool/commit/01a3d6dc91912904b4634012536c05a6c40640a7))
- add default layer height user preference ([2538fa1](https://github.com/andymai/gridfinity-layout-tool/commit/2538fa1ede1ccd303b4559696cdd6fd09dd289bf))
- add default layer height user preference ([a66aee4](https://github.com/andymai/gridfinity-layout-tool/commit/a66aee45c6111f0f5991572c877be1a2487e0d6c))
- add design-linking feature for bin-designer integration ([#456](https://github.com/andymai/gridfinity-layout-tool/issues/456)) ([df13d04](https://github.com/andymai/gridfinity-layout-tool/commit/df13d04b84f4395cd8c610c7118b760137888a3f))
- add e2e test utilities for improved isolation ([61ae65b](https://github.com/andymai/gridfinity-layout-tool/commit/61ae65b53c7aabb721a881f706ccd6d743325daf))
- add event listeners for command palette actions ([#404](https://github.com/andymai/gridfinity-layout-tool/issues/404)) ([295e69e](https://github.com/andymai/gridfinity-layout-tool/commit/295e69ead462eafc01d7e539365990c856d0cc4c))
- add expand/collapse functionality to stash ([#221](https://github.com/andymai/gridfinity-layout-tool/issues/221)) ([2f43daf](https://github.com/andymai/gridfinity-layout-tool/commit/2f43daf018414fe476bbcda90258ca59759b0099))
- add expanded bin list modal with dashboard and bulk operations ([32696ad](https://github.com/andymai/gridfinity-layout-tool/commit/32696ad8e80f6f3f09f2b45cd87984583a6795a9))
- add feature parity to mobile bin list ([2635af0](https://github.com/andymai/gridfinity-layout-tool/commit/2635af043892e2767e56c5c5f670fe52725d5bf1))
- add i18n localization system with 5 language translations ([#362](https://github.com/andymai/gridfinity-layout-tool/issues/362)) ([2da9584](https://github.com/andymai/gridfinity-layout-tool/commit/2da95840d6981f795345f8ce3053124f8d454016))
- add Inspiration Gallery with pre-made layouts ([#236](https://github.com/andymai/gridfinity-layout-tool/issues/236)) ([0ead9e4](https://github.com/andymai/gridfinity-layout-tool/commit/0ead9e469e46fd13ceb29311e883c4eadd832b73))
- add intelligent name suggestions for layouts ([#394](https://github.com/andymai/gridfinity-layout-tool/issues/394)) ([0f91c26](https://github.com/andymai/gridfinity-layout-tool/commit/0f91c26cc087d18731c75ee0933bfb71534ca9d2))
- add Labs feature flags system ([#129](https://github.com/andymai/gridfinity-layout-tool/issues/129)) ([4fa3538](https://github.com/andymai/gridfinity-layout-tool/commit/4fa3538e45025992466e5f8c6527d59177f8e1a5))
- add layout pattern detection for ML telemetry (PR 2) ([#243](https://github.com/andymai/gridfinity-layout-tool/issues/243)) ([c1a1ad8](https://github.com/andymai/gridfinity-layout-tool/commit/c1a1ad877597ee02d1bc3136d082189a9b9e6384))
- add ML telemetry for drawer resize, fill, layer move, rotation ([#227](https://github.com/andymai/gridfinity-layout-tool/issues/227)) ([3b18c44](https://github.com/andymai/gridfinity-layout-tool/commit/3b18c44d946d2b0b2106d88bc69e049d7d217411))
- add ML telemetry tracking for category changes and bin resizes ([#224](https://github.com/andymai/gridfinity-layout-tool/issues/224)) ([ab05983](https://github.com/andymai/gridfinity-layout-tool/commit/ab059835a0409318efb8e112d2f1886e6dbc0a8f))
- add mobile-optimized bin list with card layout ([ae19eba](https://github.com/andymai/gridfinity-layout-tool/commit/ae19eba64a0ab2f056573445777fda9d8236fec3))
- add print modal with configurable print view settings ([#81](https://github.com/andymai/gridfinity-layout-tool/issues/81)) ([f54535f](https://github.com/andymai/gridfinity-layout-tool/commit/f54535fb9ccc3eab49e48dbd21c97de9e09a1a2e))
- add Privacy Policy and Terms of Service pages ([#422](https://github.com/andymai/gridfinity-layout-tool/issues/422)) ([10dbb74](https://github.com/andymai/gridfinity-layout-tool/commit/10dbb74f0fa02ca5c12bfdb91f510a0adeeed70b))
- add quality feedback signals with confidence breakdown (ML PR 5) ([#246](https://github.com/andymai/gridfinity-layout-tool/issues/246)) ([7a2f44f](https://github.com/andymai/gridfinity-layout-tool/commit/7a2f44f38370e7488905d189f8db203f66b714d7))
- add Result-based import functions to ShareService ([#113](https://github.com/andymai/gridfinity-layout-tool/issues/113)) ([6f7d3cf](https://github.com/andymai/gridfinity-layout-tool/commit/6f7d3cfad3eaba482c7a1c62ea2838a39084c491))
- add Result-returning functions to storage migration layer ([#122](https://github.com/andymai/gridfinity-layout-tool/issues/122)) ([d38c661](https://github.com/andymai/gridfinity-layout-tool/commit/d38c66138a78e1b36adc71efcde3e10679558696))
- add Result-returning functions to useLayoutSwitcher hook ([#121](https://github.com/andymai/gridfinity-layout-tool/issues/121)) ([42be78e](https://github.com/andymai/gridfinity-layout-tool/commit/42be78ee4c7e372f7f2fc731931024eda522c12d))
- add Result-returning import/export functions ([#119](https://github.com/andymai/gridfinity-layout-tool/issues/119)) ([cd2ca17](https://github.com/andymai/gridfinity-layout-tool/commit/cd2ca17910c0500eca89d6b9369286fcbbe6b952))
- add Result-returning layout store operations ([#117](https://github.com/andymai/gridfinity-layout-tool/issues/117)) ([bb4f4a8](https://github.com/andymai/gridfinity-layout-tool/commit/bb4f4a8183743ab66d22b069928bd5e4a2ec8761))
- add Result-returning operations to remaining stores ([#120](https://github.com/andymai/gridfinity-layout-tool/issues/120)) ([752977c](https://github.com/andymai/gridfinity-layout-tool/commit/752977c66cd65f615dde0bab39b0c9bb0e31f02e))
- add Result-returning validation functions ([#118](https://github.com/andymai/gridfinity-layout-tool/issues/118)) ([cfd37c2](https://github.com/andymai/gridfinity-layout-tool/commit/cfd37c2cae63b015b51b9a484720eaf40e51394c))
- add Result&lt;T, E&gt; type system foundation ([#111](https://github.com/andymai/gridfinity-layout-tool/issues/111)) ([ce2d69d](https://github.com/andymai/gridfinity-layout-tool/commit/ce2d69d165944f65fb0a4f626446d0c3ebae6c00))
- add right-click context menu support to staging area ([70d64e3](https://github.com/andymai/gridfinity-layout-tool/commit/70d64e3fbdfea35c2f85a822c87b718a755c986c))
- add right-click context menu support to staging area ([1ab9cd4](https://github.com/andymai/gridfinity-layout-tool/commit/1ab9cd498ceeac8f386e593f8060dd6e31be845c))
- add save indicator, scroll shadows, and dual help shortcut ([8c2df70](https://github.com/andymai/gridfinity-layout-tool/commit/8c2df708ec3d4e85e8373fbae8db872af42c0dbc))
- add save indicator, scroll shadows, and dual help shortcut ([fcf57c9](https://github.com/andymai/gridfinity-layout-tool/commit/fcf57c92906a998888c6d96492a3df694043739f))
- add semantic data attributes for robust e2e testing ([577baef](https://github.com/andymai/gridfinity-layout-tool/commit/577baef9eba9442f4f0598df294b30bd515acda5))
- add semantic data attributes for robust e2e testing ([e9e8a31](https://github.com/andymai/gridfinity-layout-tool/commit/e9e8a313b4f1ccdc6a5a0438749a9b3c9b742313))
- Add Shared Collections for real-time collaboration ([#83](https://github.com/andymai/gridfinity-layout-tool/issues/83)) ([7429834](https://github.com/andymai/gridfinity-layout-tool/commit/74298343fcc66ca044523298da97573e97574379))
- add static content pages for SEO ([#232](https://github.com/andymai/gridfinity-layout-tool/issues/232)) ([0b51d4e](https://github.com/andymai/gridfinity-layout-tool/commit/0b51d4e303f6f8981ac8e3239f1e8c2deaf07c54))
- add STL search quick links for external websites ([#162](https://github.com/andymai/gridfinity-layout-tool/issues/162)) ([747e666](https://github.com/andymai/gridfinity-layout-tool/commit/747e66637e284ab99a27a6de9afc5a5305f1261a))
- add temporary Reddit feedback link to headers ([f4a2ca6](https://github.com/andymai/gridfinity-layout-tool/commit/f4a2ca6d0ed1d15d0a69430dde70711d09f0b3d9))
- add temporary Reddit feedback link to headers ([287f7aa](https://github.com/andymai/gridfinity-layout-tool/commit/287f7aa5c36bf3bb31ae28f8c0c9a6c2931ddad3))
- add test isolation audit script ([17539a4](https://github.com/andymai/gridfinity-layout-tool/commit/17539a4b01129e2958ce9e9305fd0e211ec2c797))
- add Vercel heartbeat for accurate online user tracking ([#177](https://github.com/andymai/gridfinity-layout-tool/issues/177)) ([6b8dbb3](https://github.com/andymai/gridfinity-layout-tool/commit/6b8dbb305c92e99cb89b452cfa1c7bb4e42d1702))
- add visual rotate button to stashed bins ([3d6241a](https://github.com/andymai/gridfinity-layout-tool/commit/3d6241a23f495df20a76da77849ca2f0ec9108f0))
- add visual rotate button to stashed bins ([d9f319e](https://github.com/andymai/gridfinity-layout-tool/commit/d9f319e11c342c302f06774336b86d83ace212e7))
- allow stash bins to have any height and remove auto-adjustment ([#152](https://github.com/andymai/gridfinity-layout-tool/issues/152)) ([8d287de](https://github.com/andymai/gridfinity-layout-tool/commit/8d287dee281d0d1867ff74ce74a76ad28871037f))
- **analytics:** add app_loaded event for DAU tracking ([#72](https://github.com/andymai/gridfinity-layout-tool/issues/72)) ([1e4f1ec](https://github.com/andymai/gridfinity-layout-tool/commit/1e4f1ec4576db8ca61ed4531d56b44ffe52c1982))
- **analytics:** add drawer purpose inference and cross-layout learning (PR 4) ([#245](https://github.com/andymai/gridfinity-layout-tool/issues/245)) ([c509405](https://github.com/andymai/gridfinity-layout-tool/commit/c50940582426181138bd71196e948975d863e97c))
- **analytics:** add label embedding buckets for ML training (PR 3) ([#244](https://github.com/andymai/gridfinity-layout-tool/issues/244)) ([dd71d43](https://github.com/andymai/gridfinity-layout-tool/commit/dd71d43b01b93235efcf7c07625b8d1246473cfa))
- **analytics:** add tracking for gallery, share modal, and collab sessions ([#293](https://github.com/andymai/gridfinity-layout-tool/issues/293)) ([9382d50](https://github.com/andymai/gridfinity-layout-tool/commit/9382d5028b2d30911142a7362d4b111b0b557e73))
- **analytics:** comprehensive PostHog tracking improvements ([#295](https://github.com/andymai/gridfinity-layout-tool/issues/295)) ([36ba91c](https://github.com/andymai/gridfinity-layout-tool/commit/36ba91cfbe5d1ec96a961d363b26c844b3420bc7))
- **analytics:** enable PostHog pageview and pageleave tracking ([#73](https://github.com/andymai/gridfinity-layout-tool/issues/73)) ([0cfaa35](https://github.com/andymai/gridfinity-layout-tool/commit/0cfaa3556250179763e01c599360bd3f5c4a6a85))
- **analytics:** enhance PostHog integration with error tracking and AI foundations ([#291](https://github.com/andymai/gridfinity-layout-tool/issues/291)) ([3d32f34](https://github.com/andymai/gridfinity-layout-tool/commit/3d32f344a13a004c825a11cd6f1fc84cd3061e37))
- **analytics:** integrate PostHog feature tracking and error capture ([#292](https://github.com/andymai/gridfinity-layout-tool/issues/292)) ([13bae51](https://github.com/andymai/gridfinity-layout-tool/commit/13bae513cb484cb2e49ff3d57aaff5c5cde10d36))
- **analytics:** setup PostHog Vercel reverse proxy ([bdd8eab](https://github.com/andymai/gridfinity-layout-tool/commit/bdd8eab80a80ce9e16bcf4a3a4bca235e7b8c8af))
- **bin-designer:** add 3D preview canvas with orbit controls ([#307](https://github.com/andymai/gridfinity-layout-tool/issues/307)) ([f3c5f66](https://github.com/andymai/gridfinity-layout-tool/commit/f3c5f667e5c97f127f6fb5233dc4dae9911744dd))
- **bin-designer:** add bin styles, dividers, scoops, and label geometry ([#308](https://github.com/andymai/gridfinity-layout-tool/issues/308)) ([6dff1fd](https://github.com/andymai/gridfinity-layout-tool/commit/6dff1fd833ed039a37e8833382961139301a45b8))
- **bin-designer:** add compartment grid editor and discrete wall thickness ([#338](https://github.com/andymai/gridfinity-layout-tool/issues/338)) ([bcd4a79](https://github.com/andymai/gridfinity-layout-tool/commit/bcd4a79191cea8eb01fd9b6f7b4a467834a827d9))
- **bin-designer:** add configurable wall/magnet/screw parameters ([#336](https://github.com/andymai/gridfinity-layout-tool/issues/336)) ([17a9f69](https://github.com/andymai/gridfinity-layout-tool/commit/17a9f69da141f860666230cfbb8a237efa5cee1f))
- **bin-designer:** add finger scoops UI and wall cutout geometry ([#359](https://github.com/andymai/gridfinity-layout-tool/issues/359)) ([36b26dc](https://github.com/andymai/gridfinity-layout-tool/commit/36b26dc903cfddec3cc4f0f8d12cee1462527694))
- **bin-designer:** add foundation types, store, storage, and route shell ([#304](https://github.com/andymai/gridfinity-layout-tool/issues/304)) ([6a0fe57](https://github.com/andymai/gridfinity-layout-tool/commit/6a0fe57d54fd060da4dd2f11e7f1596331fc8add))
- **bin-designer:** add generation engine with web worker bridge ([#305](https://github.com/andymai/gridfinity-layout-tool/issues/305)) ([173d62d](https://github.com/andymai/gridfinity-layout-tool/commit/173d62d799ea2fccd51132f823ecb86139e1c9d1))
- **bin-designer:** add half-bin socket support with per-cell segmented loft ([#342](https://github.com/andymai/gridfinity-layout-tool/issues/342)) ([0d171d4](https://github.com/andymai/gridfinity-layout-tool/commit/0d171d43781650fd2148e6b248928335079e2271))
- **bin-designer:** add parameter panel UI with all bin controls ([#306](https://github.com/andymai/gridfinity-layout-tool/issues/306)) ([2a39bf0](https://github.com/andymai/gridfinity-layout-tool/commit/2a39bf0a88acda663c056bb3ac32cee5d6953bf1))
- **bin-designer:** add revert button for mesh generation errors ([#369](https://github.com/andymai/gridfinity-layout-tool/issues/369)) ([cbff468](https://github.com/andymai/gridfinity-layout-tool/commit/cbff46809d67b182d3fc3dddaa1006c97cbbf6f8))
- **bin-designer:** add STL export, print estimates, and UX polish ([#309](https://github.com/andymai/gridfinity-layout-tool/issues/309)) ([f29edc9](https://github.com/andymai/gridfinity-layout-tool/commit/f29edc9726dd35ef686a75fef89fa9d3b0edc88e))
- **bin-designer:** add tool switcher segmented control in header ([#339](https://github.com/andymai/gridfinity-layout-tool/issues/339)) ([2d5806a](https://github.com/andymai/gridfinity-layout-tool/commit/2d5806a05a8b9e6df39539be1f991142c8b79acb))
- **bin-designer:** auto-save designs without explicit first save ([#453](https://github.com/andymai/gridfinity-layout-tool/issues/453)) ([4e933a4](https://github.com/andymai/gridfinity-layout-tool/commit/4e933a4d156434780d9331248f877984ff1d547d))
- **bin-designer:** editable export filenames with per-design persistence ([#352](https://github.com/andymai/gridfinity-layout-tool/issues/352)) ([3e6c898](https://github.com/andymai/gridfinity-layout-tool/commit/3e6c898aff203178b2aa1b5f71182301009f9e92))
- **bin-designer:** expand parametric model capabilities ([#331](https://github.com/andymai/gridfinity-layout-tool/issues/331)) ([941ba08](https://github.com/andymai/gridfinity-layout-tool/commit/941ba089b45aea38f945f6b66c3427a0f527c4d5))
- **bin-designer:** improve compartment editor UI and add 3D ghost preview ([#451](https://github.com/andymai/gridfinity-layout-tool/issues/451)) ([e8db40e](https://github.com/andymai/gridfinity-layout-tool/commit/e8db40e2ac56cc98154ca96e47637879b55b1685))
- **bin-designer:** improve My Designs modal with isometric thumbnails ([#454](https://github.com/andymai/gridfinity-layout-tool/issues/454)) ([f83c1eb](https://github.com/andymai/gridfinity-layout-tool/commit/f83c1eb883c5fcb458d3c5fb4047ecb0e9beab2e))
- **bin-designer:** improve rendering performance with mesh caching and on-demand rendering ([#346](https://github.com/andymai/gridfinity-layout-tool/issues/346)) ([2098701](https://github.com/andymai/gridfinity-layout-tool/commit/209870157ff8c307201dff07e5092f8787594f9d))
- **bin-designer:** improve wall thickness UI with snapping slider ([#450](https://github.com/andymai/gridfinity-layout-tool/issues/450)) ([c08c277](https://github.com/andymai/gridfinity-layout-tool/commit/c08c27714d8997aa5ca87e9ed0684d7ae8f609cd))
- **bin-designer:** inserts, sharing, batch export, layout integration & template library ([3b4459c](https://github.com/andymai/gridfinity-layout-tool/commit/3b4459c19eff60d538c3dcf72ca45fe203081b70))
- **bin-designer:** inserts, sharing, batch export, layout integration & template library ([#313](https://github.com/andymai/gridfinity-layout-tool/issues/313)) ([3b4459c](https://github.com/andymai/gridfinity-layout-tool/commit/3b4459c19eff60d538c3dcf72ca45fe203081b70))
- **bin-designer:** overhaul 3D preview to match layout tool style ([#333](https://github.com/andymai/gridfinity-layout-tool/issues/333)) ([a94c507](https://github.com/andymai/gridfinity-layout-tool/commit/a94c507f4aac6fd04bf6a4249727dbdbed694c4d))
- **bin-designer:** overhaul My Designs modal with grid/list view and search ([c2575ff](https://github.com/andymai/gridfinity-layout-tool/commit/c2575ff6d42be7957e0dfa5e0f425c7cf65d2940))
- **bin-designer:** redesign compartment editor UX and visuals ([#348](https://github.com/andymai/gridfinity-layout-tool/issues/348)) ([ab72238](https://github.com/andymai/gridfinity-layout-tool/commit/ab7223814304cdd09cc6131dffb83d1bd0477910))
- **bin-designer:** redesign parameter panel and enhance 3D preview ([#344](https://github.com/andymai/gridfinity-layout-tool/issues/344)) ([973d0e1](https://github.com/andymai/gridfinity-layout-tool/commit/973d0e1d4beb53cdc2969c9bde75131603d29012))
- **categories:** streamline edit UI with auto-save and quick actions ([#376](https://github.com/andymai/gridfinity-layout-tool/issues/376)) ([67a344f](https://github.com/andymai/gridfinity-layout-tool/commit/67a344f645b77c3cf09b06713838393dd606c35f))
- **collab:** add presence awareness with cursor labels and operation ghosts ([#135](https://github.com/andymai/gridfinity-layout-tool/issues/135)) ([4d71d57](https://github.com/andymai/gridfinity-layout-tool/commit/4d71d57fba4a9d56e925661025232beea6387542))
- **collab:** add selection rings, activity labels, and polished ghost previews ([#137](https://github.com/andymai/gridfinity-layout-tool/issues/137)) ([4aeb489](https://github.com/andymai/gridfinity-layout-tool/commit/4aeb489a55578fe0f9c6a6d226327888d5cc2b20))
- **collab:** smooth pixel-perfect cursor movement ([#136](https://github.com/andymai/gridfinity-layout-tool/issues/136)) ([38fe2ac](https://github.com/andymai/gridfinity-layout-tool/commit/38fe2ac69865c98794f6003dd74b0a77d07638e6))
- collapsible panels, compact inspector, and bin rotate command ([9547e36](https://github.com/andymai/gridfinity-layout-tool/commit/9547e36f8f603886a417b97b033284c353bbcad1))
- **command-palette:** add 10 new commands for common operations ([#392](https://github.com/andymai/gridfinity-layout-tool/issues/392)) ([3725675](https://github.com/andymai/gridfinity-layout-tool/commit/3725675abbbd41b8fc86ad094065881fd8252153))
- default bin designer on, Shift+D toggle, shared overlays, UX fixes ([#466](https://github.com/andymai/gridfinity-layout-tool/issues/466)) ([7507d2c](https://github.com/andymai/gridfinity-layout-tool/commit/7507d2c35535472f96007daf053da15a5178df4d))
- **design-linking:** polish UI with search, indicators, and compact layouts ([#458](https://github.com/andymai/gridfinity-layout-tool/issues/458)) ([6cf3378](https://github.com/andymai/gridfinity-layout-tool/commit/6cf3378c832eb0a9bee3994fed2fa8aa2a6e6982))
- enable stash bin selection, rotation, and editing ([e3f8424](https://github.com/andymai/gridfinity-layout-tool/commit/e3f84242f8ea3892a429599bee8e4c2e26b0931d))
- Enable stash bin selection, rotation, and editing ([7a70ffa](https://github.com/andymai/gridfinity-layout-tool/commit/7a70ffae75c2e7c17d9983d9279ff8b218a89f1c))
- enforce share permissions in Liveblocks auth endpoint ([#303](https://github.com/andymai/gridfinity-layout-tool/issues/303)) ([50d6088](https://github.com/andymai/gridfinity-layout-tool/commit/50d6088b68692c818593d5491e6fdc75c5d09bce))
- enhance command palette with frecency ranking and footer hints ([#387](https://github.com/andymai/gridfinity-layout-tool/issues/387)) ([94268ee](https://github.com/andymai/gridfinity-layout-tool/commit/94268ee7d7a7c11b8cf6f47cf424b6684b4377a4))
- expand physical units by default on desktop ([35cf45d](https://github.com/andymai/gridfinity-layout-tool/commit/35cf45dcb2fd049e5eef287b92a61c061a4df494))
- expand physical units by default on desktop ([ac4f727](https://github.com/andymai/gridfinity-layout-tool/commit/ac4f727dfc01cfa190dcc57f7d1de38ca0866cbc))
- **export:** add layout name and grid size columns to TSV/CSV exports ([#153](https://github.com/andymai/gridfinity-layout-tool/issues/153)) ([1d4cfcc](https://github.com/andymai/gridfinity-layout-tool/commit/1d4cfcc66716d5111d807aa2c8955655594c9439))
- highlight bins on row/column label hover ([5a05a15](https://github.com/andymai/gridfinity-layout-tool/commit/5a05a15613218de560b15ef68d87ebaba4e1f9f6))
- highlight bins on row/column label hover ([b092b0f](https://github.com/andymai/gridfinity-layout-tool/commit/b092b0fb5e2e177ce35f4ae0da32e373af0ee582))
- **i18n:** add interpolation mismatch checker and fix all issues ([#405](https://github.com/andymai/gridfinity-layout-tool/issues/405)) ([157228e](https://github.com/andymai/gridfinity-layout-tool/commit/157228e7232b08fb154cb56d560b454f34c73917))
- **i18n:** add SEO meta tag localization ([#372](https://github.com/andymai/gridfinity-layout-tool/issues/372)) ([7a62303](https://github.com/andymai/gridfinity-layout-tool/commit/7a6230372e0a18b3d9d17ebe3c3236e129b4623d))
- improve collection UX with invite prompt and always-visible tab ([#86](https://github.com/andymai/gridfinity-layout-tool/issues/86)) ([6b38b28](https://github.com/andymai/gridfinity-layout-tool/commit/6b38b28f025403d1cdd44d7fd554cab5b1b046ec))
- improve Layout Manager Modal design consistency ([d4b1b20](https://github.com/andymai/gridfinity-layout-tool/commit/d4b1b20fe15c32df82d2a797a479726f9ed60b36))
- improve Layout Manager Modal design consistency ([60b5344](https://github.com/andymai/gridfinity-layout-tool/commit/60b5344f2e1dfeec79060e2fd3660851920fdbd4))
- improve print feature with dynamic grid sizing and header controls ([#107](https://github.com/andymai/gridfinity-layout-tool/issues/107)) ([8f9384a](https://github.com/andymai/gridfinity-layout-tool/commit/8f9384a13012784b8dce54cd171e3c3bcd2aa9ba))
- improve SEO ranking with enhanced structured data and meta tags ([#230](https://github.com/andymai/gridfinity-layout-tool/issues/230)) ([800e2b0](https://github.com/andymai/gridfinity-layout-tool/commit/800e2b0788028dcc68135bfad5d8e00cc5659176))
- improve service worker with idle-aware updates and offline support ([fa5fb2c](https://github.com/andymai/gridfinity-layout-tool/commit/fa5fb2c88fafd88dc414693ccbff97ed871f60d2))
- increase undo history limit from 50 to 100 states ([#383](https://github.com/andymai/gridfinity-layout-tool/issues/383)) ([39cbbe1](https://github.com/andymai/gridfinity-layout-tool/commit/39cbbe172b8d81fd1650f26ae905f77d2eb34777))
- **labs:** enable collaborative editing as toggleable experiment ([#130](https://github.com/andymai/gridfinity-layout-tool/issues/130)) ([2936098](https://github.com/andymai/gridfinity-layout-tool/commit/29360980446064d6bb6652f28a03012bfd1eee77))
- **layers:** auto-expand layer height when adding new layer ([#416](https://github.com/andymai/gridfinity-layout-tool/issues/416)) ([e8bb393](https://github.com/andymai/gridfinity-layout-tool/commit/e8bb3932f9a02c1a91e0034eed39385d12ef1fed))
- **layout-manager:** add grid view with thumbnail labels ([#395](https://github.com/andymai/gridfinity-layout-tool/issues/395)) ([829d7ac](https://github.com/andymai/gridfinity-layout-tool/commit/829d7ac56302abc8486bce5865c139d96b6a3011))
- migrate API layer to Result type system ([#114](https://github.com/andymai/gridfinity-layout-tool/issues/114)) ([84e386d](https://github.com/andymai/gridfinity-layout-tool/commit/84e386daa45712103d35e9f8704f9489066f23a8))
- migrate storage layer to Result-based error handling ([#112](https://github.com/andymai/gridfinity-layout-tool/issues/112)) ([7bd2552](https://github.com/andymai/gridfinity-layout-tool/commit/7bd25529a75ced40f3bea84db7a4363ff39048b1))
- ML negative signal tracking for bin prediction training ([#228](https://github.com/andymai/gridfinity-layout-tool/issues/228)) ([47b11e9](https://github.com/andymai/gridfinity-layout-tool/commit/47b11e956780863444cbca10253b9b230827cd84))
- ML telemetry for bin deletion and move events ([#225](https://github.com/andymai/gridfinity-layout-tool/issues/225)) ([5195383](https://github.com/andymai/gridfinity-layout-tool/commit/51953839e562fce7c5e312979a3338f5e1053fba))
- ML telemetry system for bin prediction training ([#220](https://github.com/andymai/gridfinity-layout-tool/issues/220)) ([a619d87](https://github.com/andymai/gridfinity-layout-tool/commit/a619d87b4c8bc7b3650a36ceb8c662fd32b2aaf8))
- **ml:** add session workflow metrics for ML training ([#242](https://github.com/andymai/gridfinity-layout-tool/issues/242)) ([2e766bc](https://github.com/andymai/gridfinity-layout-tool/commit/2e766bc8b3f18a8d44b1de5205c163fb091824c2))
- **ml:** add temporal patterns and structure clustering (PR 6) ([#247](https://github.com/andymai/gridfinity-layout-tool/issues/247)) ([4b72074](https://github.com/andymai/gridfinity-layout-tool/commit/4b720741350d3f90c6b3fff4dafd6d84619f8c9d))
- mobile-optimized bin list with card layout ([6b449b3](https://github.com/andymai/gridfinity-layout-tool/commit/6b449b37f4c585a76d48adbbd4b7486aac8f2762))
- **mobile:** add stepper controls for grid width/depth dimensions ([ee1238a](https://github.com/andymai/gridfinity-layout-tool/commit/ee1238a184f2dd74b06556725a36a070318db569))
- **mobile:** add stepper UI to bin Width/Depth and darken drawer inputs ([#156](https://github.com/andymai/gridfinity-layout-tool/issues/156)) ([51ae566](https://github.com/andymai/gridfinity-layout-tool/commit/51ae566da18a080ce29ddade7052e8dcf0840183))
- overhaul layout manager modal UX ([e67d974](https://github.com/andymai/gridfinity-layout-tool/commit/e67d9746d28dd719c75b37885a7322999804de9a))
- preserve UI state across PWA updates ([#102](https://github.com/andymai/gridfinity-layout-tool/issues/102)) ([0f61dfd](https://github.com/andymai/gridfinity-layout-tool/commit/0f61dfdad83b7fed4a01090f2092c0945a6ab4c2))
- **preview:** add ghost wireframe for bin dimension changes ([#439](https://github.com/andymai/gridfinity-layout-tool/issues/439)) ([a1d9764](https://github.com/andymai/gridfinity-layout-tool/commit/a1d97644e384d0103e7ec4f475066e94084fd9e3))
- **print-export:** consolidate bins with same dimensions and labels in TSV/CSV export ([#413](https://github.com/andymai/gridfinity-layout-tool/issues/413)) ([51746c2](https://github.com/andymai/gridfinity-layout-tool/commit/51746c2453b3c6752992c74fb90cf08d9b5c8fe8))
- **print:** redesign print list footer with improved hierarchy ([#410](https://github.com/andymai/gridfinity-layout-tool/issues/410)) ([1881ef2](https://github.com/andymai/gridfinity-layout-tool/commit/1881ef24580679cc817c7c1144233e3220d49213))
- redesign mobile layers panel with tabbed UI ([635090b](https://github.com/andymai/gridfinity-layout-tool/commit/635090bd993cf484580154326c3631155f47f789))
- redesign mobile layers panel with tabbed UI ([2af83e0](https://github.com/andymai/gridfinity-layout-tool/commit/2af83e000e824bf789c05f88521c35ae24def03c))
- remove collection feature and PartyKit integration ([#105](https://github.com/andymai/gridfinity-layout-tool/issues/105)) ([e8f4a1a](https://github.com/andymai/gridfinity-layout-tool/commit/e8f4a1a2ce0f3a68571dd7e2a9b87a81e0574703))
- **result:** complete Phase 2 Result type audit and documentation ([#290](https://github.com/andymai/gridfinity-layout-tool/issues/290)) ([41a32bf](https://github.com/andymai/gridfinity-layout-tool/commit/41a32bf73faee4a1e29f7540316c7ed88765d134))
- **settings:** add option to save categories as default for new layouts ([#415](https://github.com/andymai/gridfinity-layout-tool/issues/415)) ([4e43d95](https://github.com/andymai/gridfinity-layout-tool/commit/4e43d95284f48869b996ee08d548503bf80fb4d5))
- show 3D preview thumbnails in design cards ([#461](https://github.com/andymai/gridfinity-layout-tool/issues/461)) ([11aed9b](https://github.com/andymai/gridfinity-layout-tool/commit/11aed9bfbbbc8cc50748dc3679b5818860f90353))
- smart rotation and bin swap UX improvements ([#384](https://github.com/andymai/gridfinity-layout-tool/issues/384)) ([9133b00](https://github.com/andymai/gridfinity-layout-tool/commit/9133b0003310e9e49b34aacadeb1f193806e182c))
- **staging:** resizable stash panel with max-height constraint ([#379](https://github.com/andymai/gridfinity-layout-tool/issues/379)) ([a121285](https://github.com/andymai/gridfinity-layout-tool/commit/a12128500b07cef62cf3a8ca5abd51ed9e9089bc))
- **staging:** smart bin clustering and responsive stash width ([#381](https://github.com/andymai/gridfinity-layout-tool/issues/381)) ([fa2435a](https://github.com/andymai/gridfinity-layout-tool/commit/fa2435a241d95dfe067b1522ea1f9a65c88207f4))
- **storage:** atomic storage API for layout operations ([#151](https://github.com/andymai/gridfinity-layout-tool/issues/151)) ([8a9f9da](https://github.com/andymai/gridfinity-layout-tool/commit/8a9f9da71f8cec730fcc919d5222c5f0e6cb7299))
- support fractional drawer dimensions and improve bin handles ([a1b9919](https://github.com/andymai/gridfinity-layout-tool/commit/a1b9919d9386bbb9e09e5e7aaa249c1e898c965a))
- support fractional drawer dimensions and improve bin handles ([3fd8536](https://github.com/andymai/gridfinity-layout-tool/commit/3fd853635f59319c3c7d691f87b6c258611cc6ae))
- **telemetry:** enhance ML telemetry with context and negative signals ([#266](https://github.com/andymai/gridfinity-layout-tool/issues/266)) ([3e06603](https://github.com/andymai/gridfinity-layout-tool/commit/3e06603500dcbf0cf76f35b778b594be178a0451))
- **ui:** add hover-revealed edit icon to category rows ([#140](https://github.com/andymai/gridfinity-layout-tool/issues/140)) ([6d6f3fd](https://github.com/andymai/gridfinity-layout-tool/commit/6d6f3fdd420fd4990393f452f4c5e37acd0b90b3))
- **ux:** improve blocked zone feedback during bin placement ([#411](https://github.com/andymai/gridfinity-layout-tool/issues/411)) ([afb3ec4](https://github.com/andymai/gridfinity-layout-tool/commit/afb3ec4d12b1e24f6197c8f470e8a058ecc9dbe2))

### Bug Fixes

- **a11y:** add focus-visible rings to collapsible toggle buttons ([#330](https://github.com/andymai/gridfinity-layout-tool/issues/330)) ([2649979](https://github.com/andymai/gridfinity-layout-tool/commit/2649979ec0fdcf317f2a0337d72a8bd4c25b129f))
- **a11y:** respect prefers-reduced-motion across all animations ([#327](https://github.com/andymai/gridfinity-layout-tool/issues/327)) ([393590c](https://github.com/andymai/gridfinity-layout-tool/commit/393590c9691a34a5ee6c1b45e7bcdcb221c2aebf))
- add afterEach cleanup to all e2e tests ([e88ac73](https://github.com/andymai/gridfinity-layout-tool/commit/e88ac7348a989f52ee552022d4415119d8289fea))
- add defensive null checks for row.labels/categoryIds access ([#104](https://github.com/andymai/gridfinity-layout-tool/issues/104)) ([ec453f4](https://github.com/andymai/gridfinity-layout-tool/commit/ec453f481446de4d4cbac058dd559aa181d81158))
- add fractionalEdgeX/Y support to updateDrawer ([7e58160](https://github.com/andymai/gridfinity-layout-tool/commit/7e581605d79ad3d5760d62ec6a3dc488b7919864))
- add missing afterEach cleanup to component tests ([b05860b](https://github.com/andymai/gridfinity-layout-tool/commit/b05860be93ba031db61571b1f8ae2fef66cf7aea))
- add missing ML telemetry tracking for label updates and exports ([#223](https://github.com/andymai/gridfinity-layout-tool/issues/223)) ([f863884](https://github.com/andymai/gridfinity-layout-tool/commit/f86388462c38a5bc516c832650aac8c47df1815b))
- add missing party name to PartySocket connection ([#98](https://github.com/andymai/gridfinity-layout-tool/issues/98)) ([0d943d4](https://github.com/andymai/gridfinity-layout-tool/commit/0d943d4542b33f7120c0503ea227b06329fb8551))
- add missing quick correction tracking for resize and delete ([#250](https://github.com/andymai/gridfinity-layout-tool/issues/250)) ([a0a9597](https://github.com/andymai/gridfinity-layout-tool/commit/a0a9597f344360b663b0fd87fdecc69a481065ee))
- add PNG favicon for Google search results ([#69](https://github.com/andymai/gridfinity-layout-tool/issues/69)) ([0127169](https://github.com/andymai/gridfinity-layout-tool/commit/01271696cbc69a64a86a4c28f87967c7a9203e28))
- add privacy and terms routes to Vercel config ([#423](https://github.com/andymai/gridfinity-layout-tool/issues/423)) ([9e6d08e](https://github.com/andymai/gridfinity-layout-tool/commit/9e6d08e934a1d469997743a78ec992de9b776a3b))
- add privacy/terms to service worker denylist ([#424](https://github.com/andymai/gridfinity-layout-tool/issues/424)) ([c02d447](https://github.com/andymai/gridfinity-layout-tool/commit/c02d4473c4f1490074a15c306fdd611970b93664))
- address e2e test failures and Copilot review comments ([2e4cf70](https://github.com/andymai/gridfinity-layout-tool/commit/2e4cf70751df1297e420c2564b7637222f58c958))
- address e2e test failures and Copilot review comments ([16acfa6](https://github.com/andymai/gridfinity-layout-tool/commit/16acfa6d561a8f2c6d86d25fcfbb12c408b6eb88))
- address ML systems review recommendations ([#248](https://github.com/andymai/gridfinity-layout-tool/issues/248)) ([e536875](https://github.com/andymai/gridfinity-layout-tool/commit/e536875923dcc0548641c3148dcba655dcbc9a71))
- address PR [#40](https://github.com/andymai/gridfinity-layout-tool/issues/40) review comments ([071a8f9](https://github.com/andymai/gridfinity-layout-tool/commit/071a8f9efe3b1b6eed6fe9106cb23267c33c7ac0))
- address PR [#40](https://github.com/andymai/gridfinity-layout-tool/issues/40) review comments ([19dd0ee](https://github.com/andymai/gridfinity-layout-tool/commit/19dd0eea99096a821d5742c343ce4facd9a0ffaf))
- address PR review comments for mobile cloud share ([c842841](https://github.com/andymai/gridfinity-layout-tool/commit/c842841e8d1a1e39addae29c64f79870d1e255b9))
- address PR review comments for MobileBinList ([216421c](https://github.com/andymai/gridfinity-layout-tool/commit/216421c7c20f40a676eca9bc53e7e94f30edbd33))
- address PR review comments for modal overhaul ([0852610](https://github.com/andymai/gridfinity-layout-tool/commit/08526105e69785c2135d574ed3d9095fdd546317))
- address security, validation, and robustness issues from code review ([#355](https://github.com/andymai/gridfinity-layout-tool/issues/355)) ([45c02d4](https://github.com/andymai/gridfinity-layout-tool/commit/45c02d457dfc0c33ee648e44630ded62d876ae5b))
- adjust banana Z position to align with grid floor ([#481](https://github.com/andymai/gridfinity-layout-tool/issues/481)) ([80fc0d7](https://github.com/andymai/gridfinity-layout-tool/commit/80fc0d75ef8da72029c4d74eef2d3ee145a4bf47))
- adjust mobile bin list styling to match app aesthetic ([fd5c692](https://github.com/andymai/gridfinity-layout-tool/commit/fd5c692e4c2e9fc8fc9bebf1856389d68f2ef403))
- **analytics:** disable automatic pageview capture to fix 1000% spike ([#311](https://github.com/andymai/gridfinity-layout-tool/issues/311)) ([a3df6b6](https://github.com/andymai/gridfinity-layout-tool/commit/a3df6b6c7530f774efe4f03158fce1028b3ad347))
- **bin-designer:** add ARIA progressbar to batch export progress ([#324](https://github.com/andymai/gridfinity-layout-tool/issues/324)) ([ac9308f](https://github.com/andymai/gridfinity-layout-tool/commit/ac9308fa1ddf0883e5948343d9413af19c40d212))
- **bin-designer:** address PR [#344](https://github.com/andymai/gridfinity-layout-tool/issues/344) review comments ([#345](https://github.com/andymai/gridfinity-layout-tool/issues/345)) ([8697547](https://github.com/andymai/gridfinity-layout-tool/commit/8697547a4cc6f797344b5e204aee1a96c05295f8))
- **bin-designer:** close mobile menu on Escape with focus restoration ([#322](https://github.com/andymai/gridfinity-layout-tool/issues/322)) ([5607c3a](https://github.com/andymai/gridfinity-layout-tool/commit/5607c3aac673131280617150a9e2cd5e6d714288))
- **bin-designer:** correct finger scoop geometry orientation ([#377](https://github.com/andymai/gridfinity-layout-tool/issues/377)) ([8b853c8](https://github.com/andymai/gridfinity-layout-tool/commit/8b853c880a25ea1437e71641a9f44645ae647d82))
- **bin-designer:** correct stacking lip and magnet/screw hole geometry ([#335](https://github.com/andymai/gridfinity-layout-tool/issues/335)) ([aecb5ed](https://github.com/andymai/gridfinity-layout-tool/commit/aecb5edf357490bfea9a4968cbb96e10369adf20))
- **bin-designer:** correct stacking lip height and improve dimension controls ([#449](https://github.com/andymai/gridfinity-layout-tool/issues/449)) ([386d15d](https://github.com/andymai/gridfinity-layout-tool/commit/386d15d219d2e7c5edfcf28b16c91cc27f48a09a))
- **bin-designer:** correct wall cutout geometry positioning ([#371](https://github.com/andymai/gridfinity-layout-tool/issues/371)) ([4c939a7](https://github.com/andymai/gridfinity-layout-tool/commit/4c939a72ad3f94d974378d101f370b02dac94cd5))
- **bin-designer:** feedback, accessibility, and empty states (batch 2) ([#318](https://github.com/andymai/gridfinity-layout-tool/issues/318)) ([fe292dc](https://github.com/andymai/gridfinity-layout-tool/commit/fe292dcd62893d0c6f145d390018c564f051c722))
- **bin-designer:** fix color picker and improve UI ([#452](https://github.com/andymai/gridfinity-layout-tool/issues/452)) ([e88b81f](https://github.com/andymai/gridfinity-layout-tool/commit/e88b81f7aed4d210eeedfbc0315e7ebcb18b8104))
- **bin-designer:** geometry and UI polish for alpha ([#310](https://github.com/andymai/gridfinity-layout-tool/issues/310)) ([ae98605](https://github.com/andymai/gridfinity-layout-tool/commit/ae9860509ac7a542034daecc73f0af28050f3ec6))
- **bin-designer:** guard against invalid compartment mesh generation ([#351](https://github.com/andymai/gridfinity-layout-tool/issues/351)) ([7248ccb](https://github.com/andymai/gridfinity-layout-tool/commit/7248ccb66d789e0c3fbe178ed43c61e9b93aa585))
- **bin-designer:** improve ARIA attributes for toggle buttons and error displays ([#321](https://github.com/andymai/gridfinity-layout-tool/issues/321)) ([4678d7f](https://github.com/andymai/gridfinity-layout-tool/commit/4678d7f5c8b34102212e6e0a9645bc40c65699f9))
- **bin-designer:** normalize toast API and add aria-busy to design list ([#325](https://github.com/andymai/gridfinity-layout-tool/issues/325)) ([4d098a5](https://github.com/andymai/gridfinity-layout-tool/commit/4d098a54b3c95782bf8c8a5a5c75daa938b5c454))
- **bin-designer:** prevent unwanted 'Untitled Bin' entries in My Designs ([#350](https://github.com/andymai/gridfinity-layout-tool/issues/350)) ([831b498](https://github.com/andymai/gridfinity-layout-tool/commit/831b4986cb04b175a701d5298bc4aafc1d2eb884))
- **bin-designer:** remove fade transition on tool switch ([#341](https://github.com/andymai/gridfinity-layout-tool/issues/341)) ([94f2cce](https://github.com/andymai/gridfinity-layout-tool/commit/94f2cce989f7afc38b4df5d9c914e3ce91fe9d43))
- **bin-designer:** remove non-null assertion in normalizeIds ([#353](https://github.com/andymai/gridfinity-layout-tool/issues/353)) ([45ecb46](https://github.com/andymai/gridfinity-layout-tool/commit/45ecb46111e6df3df4fbe3581ac219bd556e5576))
- **bin-designer:** respect prefers-reduced-motion for animations ([#326](https://github.com/andymai/gridfinity-layout-tool/issues/326)) ([1d77150](https://github.com/andymai/gridfinity-layout-tool/commit/1d771507cd427a14475c09ec94dc9c849a358528))
- **bin-designer:** touch support, confirmations, and feedback ([#320](https://github.com/andymai/gridfinity-layout-tool/issues/320)) ([9e3726e](https://github.com/andymai/gridfinity-layout-tool/commit/9e3726e29c416b18462dbbf2dc055bdc4092f6e3))
- **bin-designer:** UX polish — accessibility, feedback, and interaction improvements ([#347](https://github.com/andymai/gridfinity-layout-tool/issues/347)) ([281aa5a](https://github.com/andymai/gridfinity-layout-tool/commit/281aa5ac243a277b6263934213e25421181774cd))
- **bin-designer:** UX polish across form behavior, accessibility, and feedback ([#317](https://github.com/andymai/gridfinity-layout-tool/issues/317)) ([c33c170](https://github.com/andymai/gridfinity-layout-tool/commit/c33c17010db608145b597344809044b51a25fc03))
- **categories:** resolve color picker overlap and empty badge spacing ([#378](https://github.com/andymai/gridfinity-layout-tool/issues/378)) ([e896209](https://github.com/andymai/gridfinity-layout-tool/commit/e896209139d336423bf4ffc2ee0663577b8ef422))
- category cycling type violation, blocked zone detection, and library recovery ([#357](https://github.com/andymai/gridfinity-layout-tool/issues/357)) ([229bdaa](https://github.com/andymai/gridfinity-layout-tool/commit/229bdaa425795eaae776f06bb705042ee0666cf3))
- **ci:** align Node.js version with .nvmrc (v24) ([#397](https://github.com/andymai/gridfinity-layout-tool/issues/397)) ([291e94f](https://github.com/andymai/gridfinity-layout-tool/commit/291e94f55b76590021e3c79cec13ad4b3f4c0271))
- **ci:** update Node.js to v22 for camera-controls compatibility ([#396](https://github.com/andymai/gridfinity-layout-tool/issues/396)) ([2955920](https://github.com/andymai/gridfinity-layout-tool/commit/295592098507de9526a4fd29d5883bf010e3aeba))
- close bottom sheet when expanding bin list modal ([2a2e615](https://github.com/andymai/gridfinity-layout-tool/commit/2a2e615eff78c456ebe4dd978e1acffec4bfaaee))
- **collab:** add fallback to local mutations when Liveblocks disconnected ([#133](https://github.com/andymai/gridfinity-layout-tool/issues/133)) ([b5e7fd4](https://github.com/andymai/gridfinity-layout-tool/commit/b5e7fd4d04b3b9a0db1610433850aa6131da93a4))
- **collab:** prevent RoomProvider missing error on shared layout refresh ([#134](https://github.com/andymai/gridfinity-layout-tool/issues/134)) ([6154cf8](https://github.com/andymai/gridfinity-layout-tool/commit/6154cf863962a12f7b03c73f8cd1d9ed43789495))
- collection sync and layout switching between modes ([#88](https://github.com/andymai/gridfinity-layout-tool/issues/88)) ([9cdcd41](https://github.com/andymai/gridfinity-layout-tool/commit/9cdcd41c0a6fcabd9311baae76b72a47c474a872))
- collection sync and layout switching issues ([#92](https://github.com/andymai/gridfinity-layout-tool/issues/92)) ([c36efa6](https://github.com/andymai/gridfinity-layout-tool/commit/c36efa699072c44c0e80d9ce6cbab9f097954999))
- configure playwright for fail-fast testing ([08c838c](https://github.com/andymai/gridfinity-layout-tool/commit/08c838cbe6c4b3c816c3e0a299635737af33951a))
- correct bin positioning for fractionalEdge='start' ([47edcbc](https://github.com/andymai/gridfinity-layout-tool/commit/47edcbcdcbfbd9f3ace6c7f7c9596805a4eb8a80))
- correct inaccurate claim in guide about bins not fitting ([#234](https://github.com/andymai/gridfinity-layout-tool/issues/234)) ([e384441](https://github.com/andymai/gridfinity-layout-tool/commit/e384441a2871b49c5ac0bd06e51d4630b29c3f39))
- correct ML telemetry validation for user_hash and edit_to_done_ratio ([#264](https://github.com/andymai/gridfinity-layout-tool/issues/264)) ([fda53ab](https://github.com/andymai/gridfinity-layout-tool/commit/fda53ab1ea60f72f6eb5ea43c889bf3aa87ee807))
- **deps:** regenerate lockfile to fix npm ci sync issue ([#388](https://github.com/andymai/gridfinity-layout-tool/issues/388)) ([3c8532f](https://github.com/andymai/gridfinity-layout-tool/commit/3c8532fe0f59bd2ee361a2c257de320cf059c89f))
- detect PartyKit host by window.location instead of env var ([dd6688a](https://github.com/andymai/gridfinity-layout-tool/commit/dd6688aa8323e3bb6878191de76e16b66a7e7c7e))
- **e2e:** fix all failing e2e tests ([#181](https://github.com/andymai/gridfinity-layout-tool/issues/181)) ([7c342f1](https://github.com/andymai/gridfinity-layout-tool/commit/7c342f10c032ff1edd765f8ca424145d1f9a5d91))
- elevate z-index on hover so resize handles aren't clipped by neighbors ([357c071](https://github.com/andymai/gridfinity-layout-tool/commit/357c07185f1ee91ea35f75fc063a2fdf9c37cad2))
- elevate z-index on hover so resize handles aren't clipped by neighbors ([8675715](https://github.com/andymai/gridfinity-layout-tool/commit/8675715874be5bf2141876e63b17e0854787dec2))
- eliminate CLS by using useLayoutEffect for zoom-to-fit ([#100](https://github.com/andymai/gridfinity-layout-tool/issues/100)) ([fd0a119](https://github.com/andymai/gridfinity-layout-tool/commit/fd0a119cb3737520805da3563bd25980bf29dad0))
- **export:** use high-quality tessellation for STL export ([#445](https://github.com/andymai/gridfinity-layout-tool/issues/445)) ([360d80b](https://github.com/andymai/gridfinity-layout-tool/commit/360d80b2e02f8ef2e0b9ad0af1abb8c06f964dc4))
- fetch and import updated layout when poll detects newer server version ([#96](https://github.com/andymai/gridfinity-layout-tool/issues/96)) ([85351e7](https://github.com/andymai/gridfinity-layout-tool/commit/85351e77c680c6563785ff850f399b3d5ec7a897))
- fix hook subscription leaks and timer coordination ([9770fc4](https://github.com/andymai/gridfinity-layout-tool/commit/9770fc4854f574d36c56a196724fcf0bba399677))
- **generation:** remove broken StageCache system ([#420](https://github.com/andymai/gridfinity-layout-tool/issues/420)) ([d527ef9](https://github.com/andymai/gridfinity-layout-tool/commit/d527ef945ac423b1fd2600764ed9780d6a2df366))
- gracefully handle missing Liveblocks API key in production ([#131](https://github.com/andymai/gridfinity-layout-tool/issues/131)) ([ecb28bc](https://github.com/andymai/gridfinity-layout-tool/commit/ecb28bcc50319168ebfd9604da1d5da479638686))
- **grid-editor:** reset row/column selection anchor on layer change ([#358](https://github.com/andymai/gridfinity-layout-tool/issues/358)) ([48aeeb0](https://github.com/andymai/gridfinity-layout-tool/commit/48aeeb0add9c386fdcf50d36659b2260415baac3))
- **i18n:** clarify bin palette instruction to avoid click confusion ([#375](https://github.com/andymai/gridfinity-layout-tool/issues/375)) ([44d2a39](https://github.com/andymai/gridfinity-layout-tool/commit/44d2a39af80c4d5de56f6393f3f8530b849a8cf6))
- **i18n:** fix missing interpolation in bin list translations ([#401](https://github.com/andymai/gridfinity-layout-tool/issues/401)) ([8820b5f](https://github.com/andymai/gridfinity-layout-tool/commit/8820b5f28805045a627347c7191b7a9d60e8e9ef))
- **i18n:** fix missing interpolation in print modal translations ([#399](https://github.com/andymai/gridfinity-layout-tool/issues/399)) ([8d2c618](https://github.com/andymai/gridfinity-layout-tool/commit/8d2c6180d5a9fc78021ad55665e3c9cf12460ee0))
- improve Labs description for better Google AI summary ([#216](https://github.com/andymai/gridfinity-layout-tool/issues/216)) ([9b9f62c](https://github.com/andymai/gridfinity-layout-tool/commit/9b9f62c97a49f3a2bd098aa0a5cb725f91274c5a))
- improve mobile resize handle usability ([#192](https://github.com/andymai/gridfinity-layout-tool/issues/192)) ([c332b7e](https://github.com/andymai/gridfinity-layout-tool/commit/c332b7eb4d0703526a4e8b7f7f796d406e6882b1))
- improve PWA update detection for near-real-time updates ([0e9b49b](https://github.com/andymai/gridfinity-layout-tool/commit/0e9b49b3736e8e741a34f3592017feefa2355dcc))
- improve PWA update detection for near-real-time updates ([7e92628](https://github.com/andymai/gridfinity-layout-tool/commit/7e926280e11c13dc9cb2859c3467d902a7d1a7a9))
- improve timer cleanup in PWA update hook ([ff31ac6](https://github.com/andymai/gridfinity-layout-tool/commit/ff31ac60509bf1e7a0e6a3d984f191af1f7446f2))
- improve UX/UI accessibility and design system compliance ([#218](https://github.com/andymai/gridfinity-layout-tool/issues/218)) ([6936680](https://github.com/andymai/gridfinity-layout-tool/commit/6936680f2caa50f4834b1b54b25ee09529fa87a5))
- **interactions:** handle pointercancel and stale selections ([#356](https://github.com/andymai/gridfinity-layout-tool/issues/356)) ([c4a4ad6](https://github.com/andymai/gridfinity-layout-tool/commit/c4a4ad67ddd0b51642ced628fcecd4a48328f69c))
- **interactions:** resolve stale closure bug in mode handler wrappers ([#149](https://github.com/andymai/gridfinity-layout-tool/issues/149)) ([381a9bb](https://github.com/andymai/gridfinity-layout-tool/commit/381a9bbbe5d80c8f3d594398f5d495edfd1cc07e))
- language selector dropdown rendering behind UI elements ([#374](https://github.com/andymai/gridfinity-layout-tool/issues/374)) ([1212d93](https://github.com/andymai/gridfinity-layout-tool/commit/1212d937092f4979aaa610f41e0cf9826148a61f))
- **layers:** improve drag-and-drop reordering UX ([#176](https://github.com/andymai/gridfinity-layout-tool/issues/176)) ([e8e8a94](https://github.com/andymai/gridfinity-layout-tool/commit/e8e8a9494874ccdcf5f450e1989d61f7ec3c9f75))
- **lint:** resolve additional ESLint errors ([#368](https://github.com/andymai/gridfinity-layout-tool/issues/368)) ([1a5fbd0](https://github.com/andymai/gridfinity-layout-tool/commit/1a5fbd0cfdf3a2d20adce1a6edd53995dd4ff335))
- **lint:** resolve ESLint errors and warnings ([#367](https://github.com/andymai/gridfinity-layout-tool/issues/367)) ([f727468](https://github.com/andymai/gridfinity-layout-tool/commit/f7274684f9adce423af0d7081c246fae87107f26))
- make sitemap.xml and robots.txt accessible ([#84](https://github.com/andymai/gridfinity-layout-tool/issues/84)) ([ce1793e](https://github.com/andymai/gridfinity-layout-tool/commit/ce1793ea37987f8edc2d4094f117bf8c8542e343))
- match layout card thumbnail bg to inspiration gallery ([958edf8](https://github.com/andymai/gridfinity-layout-tool/commit/958edf8142c79f30db8be6f05af6405bee586b3d))
- **mobile:** align bin inspector steppers with settings panel styling ([#163](https://github.com/andymai/gridfinity-layout-tool/issues/163)) ([7e67a62](https://github.com/andymai/gridfinity-layout-tool/commit/7e67a62e82e8a69be0aa7a85df76b8bd85d24daa))
- **modals:** use portals to escape parent stacking contexts ([#386](https://github.com/andymai/gridfinity-layout-tool/issues/386)) ([8afc0a5](https://github.com/andymai/gridfinity-layout-tool/commit/8afc0a59732d7e97958a8d42c7bc5645098c2fc2))
- PartyKit deployment on Vercel ([#85](https://github.com/andymai/gridfinity-layout-tool/issues/85)) ([171dda7](https://github.com/andymai/gridfinity-layout-tool/commit/171dda76e77b1d40e98e0d7973c26a24197dc0ea))
- PartyKit host detection and collection navigation ([#91](https://github.com/andymai/gridfinity-layout-tool/issues/91)) ([187e94a](https://github.com/andymai/gridfinity-layout-tool/commit/187e94aeb852412caea1391bbe0309b72f86e635))
- persist and restore active layout when rejoining collections ([#87](https://github.com/andymai/gridfinity-layout-tool/issues/87)) ([bae0c52](https://github.com/andymai/gridfinity-layout-tool/commit/bae0c52907d64b99b3862aba789ba7fda54cf3c9))
- prevent #local hash in collection URLs + add sync debug logging ([#93](https://github.com/andymai/gridfinity-layout-tool/issues/93)) ([caa1911](https://github.com/andymai/gridfinity-layout-tool/commit/caa1911df54c41261f7941cdaab2dfce227e9450))
- prevent cloud fetch for local-only layouts ([#150](https://github.com/andymai/gridfinity-layout-tool/issues/150)) ([0ac5443](https://github.com/andymai/gridfinity-layout-tool/commit/0ac5443bff3b579b7bc0a7f76ca908cce4941c1d))
- prevent CLS from categories panel on initial load ([#70](https://github.com/andymai/gridfinity-layout-tool/issues/70)) ([2bd9afc](https://github.com/andymai/gridfinity-layout-tool/commit/2bd9afcaea373f4385014887357c8e0f460ffd2e))
- prevent CLS with CSS fade-in animation and sync zoom calculation ([#101](https://github.com/andymai/gridfinity-layout-tool/issues/101)) ([eaa51dd](https://github.com/andymai/gridfinity-layout-tool/commit/eaa51dd734db8e285c769bc78156d2df2b8abfd2))
- prevent collection sync loops with edit source tracking ([#103](https://github.com/andymai/gridfinity-layout-tool/issues/103)) ([973d474](https://github.com/andymai/gridfinity-layout-tool/commit/973d4749c1a801761e78cb6ad5b246ca652cf8b2))
- prevent dropdown toggles from dismissing modal ([07c7955](https://github.com/andymai/gridfinity-layout-tool/commit/07c79555f86203c5ae0bc84e2800020b30848d8e))
- prevent half-bin mode toggle when fractional bins exist ([a37b95b](https://github.com/andymai/gridfinity-layout-tool/commit/a37b95b7c1c80d202e28921ec7bbcd6f7815d3db))
- prevent half-bin mode toggle when fractional bins exist ([c5fbae4](https://github.com/andymai/gridfinity-layout-tool/commit/c5fbae436ab67ec172399502cb20a88a346bb839))
- prevent PartyKit WebSocket reconnection loops ([#99](https://github.com/andymai/gridfinity-layout-tool/issues/99)) ([65b54df](https://github.com/andymai/gridfinity-layout-tool/commit/65b54df6ee0be1ede6e6ad7cc62463811389ee0b))
- prevent polling effect from clearing push timeout ([#95](https://github.com/andymai/gridfinity-layout-tool/issues/95)) ([bce7b5c](https://github.com/andymai/gridfinity-layout-tool/commit/bce7b5c391c59d82545a579d709aff52b4069308))
- prevent race conditions in layout switching ([d3d7619](https://github.com/andymai/gridfinity-layout-tool/commit/d3d761928c2f9c46cfbf32e0cd7def3b0f0fcc0a))
- **print:** correct bin positioning for fractional drawer dimensions ([#154](https://github.com/andymai/gridfinity-layout-tool/issues/154)) ([3cc40f2](https://github.com/andymai/gridfinity-layout-tool/commit/3cc40f28b2d10f18f8bdde270fc1e18fadd47b1a))
- redirect Claude hook output to stderr for proper visibility ([#460](https://github.com/andymai/gridfinity-layout-tool/issues/460)) ([e1ecf4c](https://github.com/andymai/gridfinity-layout-tool/commit/e1ecf4c5abb3cb36af337e4a34b87abe6263d56e))
- remove build step from pre-commit and fix failing tests ([#457](https://github.com/andymai/gridfinity-layout-tool/issues/457)) ([1f0da27](https://github.com/andymai/gridfinity-layout-tool/commit/1f0da270e3258309be1e3d9d085d40a6ea64633a))
- remove duplicate export button from bin designer header ([#462](https://github.com/andymai/gridfinity-layout-tool/issues/462)) ([177c31f](https://github.com/andymai/gridfinity-layout-tool/commit/177c31f217abe9d7147a0a2de2b9638c4e17d8ba))
- remove GitHub links from static pages and structured data ([#233](https://github.com/andymai/gridfinity-layout-tool/issues/233)) ([c190b84](https://github.com/andymai/gridfinity-layout-tool/commit/c190b842be6b09b33c0e0453e5e9fe0e12a34c47))
- remove inaccurate open source claim from static page footer ([#235](https://github.com/andymai/gridfinity-layout-tool/issues/235)) ([377f261](https://github.com/andymai/gridfinity-layout-tool/commit/377f2614223113e0710282264f0d7368575957fe))
- remove min-height from categories panel causing overflow ([#71](https://github.com/andymai/gridfinity-layout-tool/issues/71)) ([e2c2fb5](https://github.com/andymai/gridfinity-layout-tool/commit/e2c2fb5d019d9594f62bfd035ca9fa58dfffbacc))
- remove noisy toast when bookmarked layout is deleted ([#115](https://github.com/andymai/gridfinity-layout-tool/issues/115)) ([4001f7a](https://github.com/andymai/gridfinity-layout-tool/commit/4001f7a5b3d294145be69da1f8d1a1507d11c8a1))
- remove redundant STAGING_ID filter in ToolsTab ([514ae8e](https://github.com/andymai/gridfinity-layout-tool/commit/514ae8ee01073328282a76e11ad95d7f7174c813))
- rename print toggle label from "Category Colors" to "Categories" ([#82](https://github.com/andymai/gridfinity-layout-tool/issues/82)) ([7a819c0](https://github.com/andymai/gridfinity-layout-tool/commit/7a819c03a7686422cc4ae24f2784a60d0463c524))
- render CollectionBanner for live sync and add membership UI ([#89](https://github.com/andymai/gridfinity-layout-tool/issues/89)) ([f679f70](https://github.com/andymai/gridfinity-layout-tool/commit/f679f700ee1afa36dec555eb3f4ef248beadaa04))
- replace fragile selectors in e2e fixtures ([7f9ab37](https://github.com/andymai/gridfinity-layout-tool/commit/7f9ab371a7dd4d85a0aa614627cf277567ff13c7))
- resolve activeLayer reactivity issue ([c254a2e](https://github.com/andymai/gridfinity-layout-tool/commit/c254a2ee3d2ec22884db7255e4c6d3e53fd9fec3))
- resolve API TypeScript errors for Vercel build ([#299](https://github.com/andymai/gridfinity-layout-tool/issues/299)) ([a1bdced](https://github.com/andymai/gridfinity-layout-tool/commit/a1bdced3814c3ba7caf7e5632f3e658921e717bb))
- resolve circular dependency warnings in build ([#297](https://github.com/andymai/gridfinity-layout-tool/issues/297)) ([c97874b](https://github.com/andymai/gridfinity-layout-tool/commit/c97874b2b87a88ae675c5dad6699646e40d48d4b))
- resolve npm vulnerabilities and deprecation warnings ([#360](https://github.com/andymai/gridfinity-layout-tool/issues/360)) ([a7a4b94](https://github.com/andymai/gridfinity-layout-tool/commit/a7a4b94744873f3df9546fe8d9df593aa9827c65))
- resolve remaining Vercel API TypeScript errors ([#300](https://github.com/andymai/gridfinity-layout-tool/issues/300)) ([a8ea076](https://github.com/andymai/gridfinity-layout-tool/commit/a8ea0763185983c88a3dd7742244ea74cef5b03c))
- rotate drag preview labels to match static bin logic ([#178](https://github.com/andymai/gridfinity-layout-tool/issues/178)) ([13c82fe](https://github.com/andymai/gridfinity-layout-tool/commit/13c82fed8b006212153ac954a1170d4adba9e103))
- security hardening, reliability, and code quality improvements ([#312](https://github.com/andymai/gridfinity-layout-tool/issues/312)) ([d2970ff](https://github.com/andymai/gridfinity-layout-tool/commit/d2970ff223d47bcb550a3ef97053e2a5dcfb3a68))
- separate PartyKit deployment from Vercel build ([b304435](https://github.com/andymai/gridfinity-layout-tool/commit/b304435f5651678c61b0b31749ab73ce31742c1f))
- share API validation and presence UI improvements ([#132](https://github.com/andymai/gridfinity-layout-tool/issues/132)) ([4dae2ac](https://github.com/andymai/gridfinity-layout-tool/commit/4dae2ac03a21441167e5ad3435eed9441d8f449a))
- skip flaky rotation E2E tests, add unit tests ([47d5c28](https://github.com/andymai/gridfinity-layout-tool/commit/47d5c28b307b35a02ab2c4d927b49757dd5572c7))
- skip heartbeat when offline, add try/catch for safety ([0bc59f7](https://github.com/andymai/gridfinity-layout-tool/commit/0bc59f728e5b023d52720d2a3c1a2ef31ebb6770))
- skip heartbeat when offline, add try/catch for safety ([#179](https://github.com/andymai/gridfinity-layout-tool/issues/179)) ([784c7eb](https://github.com/andymai/gridfinity-layout-tool/commit/784c7ebb5746ab4c7c825d037e8853cfaa901713))
- **staging:** elevate z-index of hovered/selected bins in stash ([#380](https://github.com/andymai/gridfinity-layout-tool/issues/380)) ([560e017](https://github.com/andymai/gridfinity-layout-tool/commit/560e017cbfb789cb9bd8e2f35de29cb6399dfc5f))
- standardize store tests with resetAllStores pattern ([8a416de](https://github.com/andymai/gridfinity-layout-tool/commit/8a416de0f8bb2e9d0032f1d6ae14058f92d4829e))
- support fractional depth bins in staging area ([85c2539](https://github.com/andymai/gridfinity-layout-tool/commit/85c2539ce9a8d4d5be60362cec554b68006ac4c7))
- support fractional depth bins in staging area ([bc61deb](https://github.com/andymai/gridfinity-layout-tool/commit/bc61debe07283e3f7b55e6d6ba59f2ce3c13f7a1))
- **test:** add 60s timeout to performance test ([#400](https://github.com/andymai/gridfinity-layout-tool/issues/400)) ([ae545d2](https://github.com/andymai/gridfinity-layout-tool/commit/ae545d2ce2c844a7bd862ac3ca526c40c45e22fd))
- **test:** increase global timeout and optimize workers for CI ([#402](https://github.com/andymai/gridfinity-layout-tool/issues/402)) ([ffb957c](https://github.com/andymai/gridfinity-layout-tool/commit/ffb957c5e437f1dcd0107cf522791026c1859e3b))
- **test:** increase performance test thresholds for CI ([#398](https://github.com/andymai/gridfinity-layout-tool/issues/398)) ([b25008d](https://github.com/andymai/gridfinity-layout-tool/commit/b25008db9d5ce16eb3a54f45b94a64b1e06dfffb))
- **test:** increase test timeout and fix flaky CI tests ([#390](https://github.com/andymai/gridfinity-layout-tool/issues/390)) ([1a2564c](https://github.com/andymai/gridfinity-layout-tool/commit/1a2564caacd3a735a5935f46ae183092fb302a55))
- **test:** increase test timeout to 10s for CI stability ([#389](https://github.com/andymai/gridfinity-layout-tool/issues/389)) ([c2494c0](https://github.com/andymai/gridfinity-layout-tool/commit/c2494c09b2a67422de59c37a02b0bbc12641783c))
- **test:** increase undo/redo performance threshold for CI ([#391](https://github.com/andymai/gridfinity-layout-tool/issues/391)) ([fdb29ef](https://github.com/andymai/gridfinity-layout-tool/commit/fdb29ef32d2550e9e4cc642a1d38ea1abdabe6dc))
- **test:** lower coverage thresholds after i18n PRs ([#403](https://github.com/andymai/gridfinity-layout-tool/issues/403)) ([c31bff1](https://github.com/andymai/gridfinity-layout-tool/commit/c31bff1ce49673a16269dd459b4792883c58052f))
- **ui:** improve multi-bin custom property form layout ([#175](https://github.com/andymai/gridfinity-layout-tool/issues/175)) ([e4c13ce](https://github.com/andymai/gridfinity-layout-tool/commit/e4c13ce1af1206f52a40d2db137cf8605149ceae))
- update E2E tests for i18n-changed labels ([#373](https://github.com/andymai/gridfinity-layout-tool/issues/373)) ([cf338dd](https://github.com/andymai/gridfinity-layout-tool/commit/cf338dd1fec0deaf6f03ff55df4b13eeb5bc4c6b))
- update test mock paths for Phase 5 refactored modules ([#206](https://github.com/andymai/gridfinity-layout-tool/issues/206)) ([1166b25](https://github.com/andymai/gridfinity-layout-tool/commit/1166b2535674b0c2c71904e5fbd75866bc8825b2))
- use final bin height in layer movement validation ([81adb04](https://github.com/andymai/gridfinity-layout-tool/commit/81adb0404c15c45d1275369c264a6c618d08dd43))
- use full page width for print output instead of preview width ([#108](https://github.com/andymai/gridfinity-layout-tool/issues/108)) ([745cacb](https://github.com/andymai/gridfinity-layout-tool/commit/745cacba9a6e80e035152c8a8d630704219eb0b7))
- use official PostHog GitHub Action for source map uploads ([#296](https://github.com/andymai/gridfinity-layout-tool/issues/296)) ([84c9fd9](https://github.com/andymai/gridfinity-layout-tool/commit/84c9fd9a6da6d011af06c65fc0b981bcea53e38d))
- use opacity-50 for disabled button state ([075a756](https://github.com/andymai/gridfinity-layout-tool/commit/075a756bc6040c46154039c4463287c4e933a81d))
- use ref pattern for pushChanges in collection sync timeout ([#94](https://github.com/andymai/gridfinity-layout-tool/issues/94)) ([7e2bd4f](https://github.com/andymai/gridfinity-layout-tool/commit/7e2bd4f470fae2326442ce4e609eaa2e39bec754))
- use responsive context in InspirationGallery ([17b6709](https://github.com/andymai/gridfinity-layout-tool/commit/17b6709f6d26e0b26c9a367ad7e18bcfa380108a))
- **ux:** design system tokens, accessibility, and touch targets ([#328](https://github.com/andymai/gridfinity-layout-tool/issues/328)) ([3e374f1](https://github.com/andymai/gridfinity-layout-tool/commit/3e374f13a27f6160b3fc426ee67dfc69203585bc))
- **ux:** design system tokens, touch targets, and gallery UX ([#323](https://github.com/andymai/gridfinity-layout-tool/issues/323)) ([94cfa44](https://github.com/andymai/gridfinity-layout-tool/commit/94cfa446792e791605bfb4dde62e7aae82452e31))
- **ux:** help modal accessibility and labs design tokens ([#329](https://github.com/andymai/gridfinity-layout-tool/issues/329)) ([f958538](https://github.com/andymai/gridfinity-layout-tool/commit/f95853801d1376b8834b19145b44d6eeca98cb8c))
- **ux:** improve loading states, accessibility, and visual consistency ([#319](https://github.com/andymai/gridfinity-layout-tool/issues/319)) ([f3c9be3](https://github.com/andymai/gridfinity-layout-tool/commit/f3c9be3e9ec22547d55544c097bb796496dbbea9))
- wire up engagement milestone tracking for PostHog funnel ([#302](https://github.com/andymai/gridfinity-layout-tool/issues/302)) ([e05a518](https://github.com/andymai/gridfinity-layout-tool/commit/e05a5189524b37e03c97ebb1c1a503d96ea6bce4))

### Performance

- dynamic quality bin generation with edge lines ([#438](https://github.com/andymai/gridfinity-layout-tool/issues/438)) ([88f9814](https://github.com/andymai/gridfinity-layout-tool/commit/88f9814fa3c8d0dffe7716876b09d0ac21cc8364))
- improve INP and CLS performance ([309b4ba](https://github.com/andymai/gridfinity-layout-tool/commit/309b4ba56aa725a627f0d09a5d0a5d8e97c5a957))
- lazy load modals and memoize grid label arrays ([#217](https://github.com/andymai/gridfinity-layout-tool/issues/217)) ([31a6572](https://github.com/andymai/gridfinity-layout-tool/commit/31a657210e5c408627827bb11939759bd7818939))
- lazy-load BinListModal to reduce main bundle by 61 kB ([#301](https://github.com/andymai/gridfinity-layout-tool/issues/301)) ([b8bea96](https://github.com/andymai/gridfinity-layout-tool/commit/b8bea96b13b969eef291d71846c2918975dbf41d))
- lazy-load Liveblocks to reduce main bundle by 62KB ([#138](https://github.com/andymai/gridfinity-layout-tool/issues/138)) ([40ac748](https://github.com/andymai/gridfinity-layout-tool/commit/40ac7483b7970db6ac6c0714c074504a2ebf7c21))
- migrate hot-path components to focused Zustand stores ([#161](https://github.com/andymai/gridfinity-layout-tool/issues/161)) ([dbcae17](https://github.com/andymai/gridfinity-layout-tool/commit/dbcae173715750b3a9c713a47443754850bc2407))
- optimize O(n²) lookups in grid rendering components ([#267](https://github.com/andymai/gridfinity-layout-tool/issues/267)) ([50a0c87](https://github.com/andymai/gridfinity-layout-tool/commit/50a0c87180a9a68df7c686fb08677f7bf8650af2))
- optimize pre-commit test execution for high-core CPUs ([#298](https://github.com/andymai/gridfinity-layout-tool/issues/298)) ([c087be7](https://github.com/andymai/gridfinity-layout-tool/commit/c087be732674346860db4ae3bf959ea4332b88eb))
- optimize service worker updates on Vercel deployments ([#125](https://github.com/andymai/gridfinity-layout-tool/issues/125)) ([06359c0](https://github.com/andymai/gridfinity-layout-tool/commit/06359c0325edd9a6480631907d40079017c86557))

### Refactoring

- complete Result API migration, remove dual APIs ([#127](https://github.com/andymai/gridfinity-layout-tool/issues/127)) ([1af3276](https://github.com/andymai/gridfinity-layout-tool/commit/1af327676108851941b82c0613abb8d4217d4f43))
