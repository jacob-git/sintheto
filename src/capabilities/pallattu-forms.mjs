import { copyKeepField, copySourceField } from '../entity-operations.mjs';
import { entityTextLimit } from '../form-limits.mjs';
import { pallattuFormsVersion, readPallattuPackage, supportedPallattuFormsVersions } from '../packs/pallattu-assets.mjs';
import { esc } from '../render.mjs';
import { text } from '../validation.mjs';
import { entityFormCapability, recordLabel } from './entity-form.mjs';

const packageName = '@pallattu/forms';
const mountPath = '/__sintheto/pallattu-forms-client.mjs';

function buildMountScript(vendorPath) {
  return `import { PallattuForm } from "${vendorPath}";
for (const panel of document.querySelectorAll("[data-sintheto-form]")) {
  const mount = panel.querySelector("[data-form-mount]");
  const fallback = panel.querySelector("[data-form-fallback]");
  try {
    const config = JSON.parse(panel.dataset.sinthetoForm);
    new PallattuForm(mount, {
      schema: config.schema,
      locale: config.locale,
      onSubmit: ({ values }) => {
        const postForm = document.createElement("form");
        postForm.method = "post";
        postForm.action = config.action;
        postForm.hidden = true;
        for (const [key, rawValue] of Object.entries(values)) {
          if (rawValue === undefined || rawValue === null || rawValue === "") continue;
          if (key === "${copyKeepField}") {
            if (rawValue !== true) continue;
            const input = document.createElement("input");
            input.type = "hidden";
            input.name = key;
            input.value = "yes";
            postForm.appendChild(input);
            continue;
          }
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = key;
          input.value = typeof rawValue === "boolean" ? (rawValue ? "true" : "false") : String(rawValue);
          postForm.appendChild(input);
        }
        document.body.appendChild(postForm);
        postForm.submit();
      }
    });
    fallback.hidden = true;
  } catch (error) {
    mount.replaceChildren();
    console.error("Sintheto could not enhance this form:", error);
  }
}
`;
}

function mapEntityField(field, { entities, readEntity, locale }) {
  const t = locale.t;
  const msg = locale.msg;
  const hasDefault = Object.hasOwn(field, 'default');
  const required = Boolean(field.required && !hasDefault);
  const base = { name: field.id, label: t(field.label), required };

  if (field.type === 'reference') {
    const target = entities.get(field.target);
    const options = [
      { value: '', label: msg('entity.selectRecord') },
      ...readEntity(field.target)
        .filter(row => !row.archivedAt)
        .map(row => ({ value: row.id, label: String(recordLabel(row, target)) }))
    ];
    return { ...base, type: 'select', options };
  }

  if (field.type === 'boolean') {
    const emptyLabel = msg(hasDefault ? 'entity.useDefault' : 'entity.selectValue');
    return {
      ...base,
      type: 'select',
      options: [
        { value: '', label: emptyLabel },
        { value: 'true', label: msg('entity.yes') },
        { value: 'false', label: msg('entity.no') }
      ]
    };
  }

  if (field.type === 'number') {
    return {
      ...base,
      type: field.currency ? 'currency' : 'number',
      ...(field.currency ? { currency: field.currency } : {}),
      ...(hasDefault ? { placeholder: String(field.default) } : {})
    };
  }

  if (field.type === 'date') {
    return { ...base, type: 'date', ...(hasDefault ? { placeholder: String(field.default) } : {}) };
  }

  if (field.type === 'time') {
    return {
      ...base,
      type: 'text',
      pattern: '^(?:[01]\\d|2[0-3]):[0-5]\\d$',
      patternMessage: t(field.label) + ' must use HH:MM format.',
      placeholder: hasDefault ? String(field.default) : '09:30'
    };
  }

  return {
    ...base,
    type: 'text',
    maxLength: entityTextLimit,
    ...(hasDefault ? { placeholder: String(field.default) } : {})
  };
}

function buildClientSchema(block, context, entity, saved) {
  const { locale } = context;
  const { t, msg } = locale;
  const fields = entity.fields.map(field => mapEntityField(field, context));
  const copy = block.copyChildren;
  if (copy) {
    fields.push({
      name: copySourceField,
      label: t(copy.label),
      type: 'select',
      options: [
        { value: '', label: msg('entity.copyNone') },
        ...saved.map(row => ({ value: row.id, label: String(recordLabel(row, entity)) }))
      ]
    });
    if (copy.optionalKeepLabel) {
      fields.push({ name: copyKeepField, label: t(copy.optionalKeepLabel), type: 'checkbox' });
    }
  }
  return { schemaVersion: 1, id: block.id, title: t(block.heading), fields };
}

export function registerPallattuForms(registry, options = {}) {
  const version = options.version ?? pallattuFormsVersion;
  const pkg = readPallattuPackage('forms', { ...options, version });
  return registerFormsWithModule(registry, pkg.esm(), { version: pkg.version });
}

export function registerFormsWithModule(registry, moduleSource, { version = pallattuFormsVersion } = {}) {
  if (!supportedPallattuFormsVersions.includes(version)) {
    throw new Error('Unsupported ' + packageName + ' version: ' + version + '.');
  }
  const vendorPath = '/__sintheto/pallattu-forms-' + version + '.mjs';
  const mountScript = buildMountScript(vendorPath);
  registry.register('pallattu-form', {
    catalog: { provider: packageName, version },
    scripts: [mountPath],
    validate(block, at) {
      if (Object.hasOwn(block, 'intro') && block.intro !== undefined) text(block.intro, at + '.intro', 1000);
      const { intro, ...rest } = block;
      entityFormCapability.validate({ ...rest, type: 'entity-form' }, at);
    },
    validateLinks: entityFormCapability.validateLinks,
    render(block, context) {
      const { appId, appPrefix = '', entities, readEntity, locale } = context;
      const entity = entities.get(block.entity);
      const saved = readEntity(entity.id).filter(row => !row.archivedAt);
      const action = appPrefix + '/' + appId + '/' + block.id;
      const config = { schema: buildClientSchema(block, context, entity, saved), action, locale: locale.lang };
      const intro = block.intro ? '<p class="form-pattern-intro">' + esc(locale.t(block.intro)) + '</p>' : '';
      const fallback = '<div class="form-pattern" data-form-fallback>' + intro + entityFormCapability.render(block, context) + '</div>';
      return '<section data-sintheto-form="' + esc(JSON.stringify(config)) + '"><div data-form-mount></div>' + fallback + '</section>';
    },
    action: entityFormCapability.action
  });
  return new Map([[vendorPath, moduleSource], [mountPath, mountScript]]);
}
