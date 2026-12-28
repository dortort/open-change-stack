import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
import { c as createFlowDiagram, s as styles_default } from './flowDiagram-JAYNFW54-C_Pjyf3D.mjs';
import './chunk-KTR4FSNJ-BIDLSew_.mjs';
import { _ as __name } from './mermaid.core-CRDRLyWE.mjs';
import './chunk-5VM5RSS4-QtX2IoWH.mjs';
import './chunk-3BJB4PZV-BlFAei1b.mjs';
import './chunk-XXDRQBXY-CxDJpsIQ.mjs';
import './chunk-CNRTWJTD-BPRj5OAv.mjs';
import './chunk-D5HYT7QG-BxBmO773.mjs';
import './_commonjsHelpers-BpiBbe5k.mjs';

// src/diagrams/swimlanes/styles.ts
var getStyles = /* @__PURE__ */ __name((options) => `${styles_default(options)}
  .swimlane.cluster:not([data-color-id]) rect {
    stroke: ${options.clusterBorder} !important;
  }
  [data-look="neo"].cluster rect {
    filter: none;
  }
`, "getStyles");
var styles_default2 = getStyles;

// src/diagrams/swimlanes/swimlanesDiagram.ts
var diagram = createFlowDiagram({ styles: styles_default2 });

export { diagram };
