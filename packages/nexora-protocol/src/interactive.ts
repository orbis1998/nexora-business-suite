/** Converts a NEXORA presentation into the OpenWA 5.15.1 interactive document. It does not search or book. */

export type Choice = { key: string; label: string };
export type UrlChoice = { type: "url"; label: string; url: string };

export type AiPresentation =
  | { kind: "text"; body: string }
  | { kind: "buttons"; conversationId: string; body: string; footer?: string; imageUrl?: string; choices?: Choice[]; urlChoices?: UrlChoice[] }
  | {
      kind: "list";
      conversationId: string;
      body: string;
      buttonLabel?: string;
      rows: { key: string; title: string; description?: string }[];
    }
  | {
      kind: "form";
      conversationId: string;
      body: string;
      questions: {
        key: string;
        label: string;
        select: "singleSelect" | "multiSelect";
        allowCustomAnswer?: boolean;
        options: Choice[];
      }[];
      textFields?: string[];
    }
  | {
      kind: "carousel";
      conversationId: string;
      body: string;
      cards: { body: string; imageUrl: string; choices?: Choice[]; urlChoices?: UrlChoice[] }[];
    }
  | {
      kind: "booking";
      conversationId: string;
      body: string;
      title?: string;
      startAt: string;
      endAt?: string;
      location?: string;
      phoneNumber?: string;
      url?: string;
    };

export type InteractiveDocument = {
  type: "buttons" | "list" | "form" | "carousel" | "booking";
  version: 1;
  body: string;
  [key: string]: unknown;
};

export type RenderedMessage =
  | { mode: "text"; body: string }
  | { mode: "interactive"; content: InteractiveDocument; followUp?: string };

type ReplyAction = { type: "reply"; id: string; label: string };
type LinkAction = { type: "url"; label: string; url: string };

export function replyId(conversationId: string, key: string): string {
  const conversation = conversationId.replace(/[^a-zA-Z0-9]/g, "");
  const choice = key.replace(/[^a-zA-Z0-9]/g, "");
  if (!conversation || !choice) throw new Error("Identifiant de réponse incomplet");
  return `nxr${conversation}${choice}`;
}

function replies(conversationId: string, choices: Choice[]): ReplyAction[] {
  if (choices.length === 0) throw new Error("Au moins un choix est requis");
  const used = new Set<string>();
  return choices.map((choice) => {
    const id = replyId(conversationId, choice.key);
    const label = choice.label.trim();
    if (!label) throw new Error("Libellé de choix requis");
    if (used.has(id)) throw new Error("Identifiant de réponse en double");
    used.add(id);
    return { type: "reply" as const, id, label };
  });
}

function urlActions(choices: UrlChoice[]): LinkAction[] {
  if (choices.length === 0) throw new Error("Au moins un lien est requis");
  return choices.map((choice) => {
    const label = choice.label.trim();
    const url = choice.url.trim();
    if (!label) throw new Error("Libellé de lien requis");
    if (!/^https?:\/\/.+/i.test(url)) throw new Error("URL HTTP(S) invalide");
    return { type: "url" as const, label, url };
  });
}

function resolveCardActions(conversationId: string, choices?: Choice[], urlChoices?: UrlChoice[]): (ReplyAction | LinkAction)[] {
  if (urlChoices && urlChoices.length > 0) return urlActions(urlChoices);
  return replies(conversationId, choices ?? []);
}

function httpsImage(value: string): string {
  if (!/^https:\/\/.+/i.test(value.trim())) {
    throw new Error("Le carrousel exige une image HTTPS de l'établissement");
  }
  return value.trim();
}

export function renderInteractive(message: AiPresentation): RenderedMessage {
  if (message.kind === "text") {
    const body = message.body.trim();
    if (!body) throw new Error("Message vide");
    return { mode: "text", body };
  }

  if (message.kind === "buttons") {
    const imageUrl = message.imageUrl?.trim();
    return {
      mode: "interactive",
      content: {
        type: "buttons",
        version: 1,
        body: required(message.body),
        ...(message.footer ? { footer: message.footer } : {}),
        ...(imageUrl && /^https:\/\/.+/i.test(imageUrl)
          ? { header: { type: "image" as const, source: imageUrl } }
          : {}),
        actions: resolveCardActions(message.conversationId, message.choices, message.urlChoices),
      },
    };
  }

  if (message.kind === "list") {
    if (message.rows.length === 0) throw new Error("La liste est vide");
    const ids = new Set<string>();
    const rows = message.rows.map((row) => {
      const id = replyId(message.conversationId, row.key);
      if (ids.has(id)) throw new Error("Identifiant de ligne en double");
      ids.add(id);
      const title = row.title.trim();
      if (!title) throw new Error("Titre de ligne requis");
      return {
        id,
        title,
        ...(row.description?.trim() ? { description: row.description.trim() } : {}),
      };
    });
    return {
      mode: "interactive",
      content: {
        type: "list",
        version: 1,
        body: required(message.body),
        buttonLabel: message.buttonLabel?.trim() || "Voir les choix",
        sections: [{ rows }],
      },
    };
  }

  if (message.kind === "form") {
    const followUp = (message.textFields ?? []).map((field) => field.trim()).filter(Boolean);
    const questions = message.questions.map((question) => ({
      type: question.select,
      id: replyId(message.conversationId, question.key),
      label: required(question.label),
      ...(question.allowCustomAnswer === undefined ? {} : { allowCustomAnswer: question.allowCustomAnswer }),
      options: question.options.map((option) => ({
        id: replyId(message.conversationId, `${question.key}${option.key}`),
        label: required(option.label),
      })),
    }));
    if (questions.length === 0) {
      return { mode: "text", body: followUp.join("\n") || required(message.body) };
    }
    return {
      mode: "interactive",
      content: {
        type: "form",
        version: 1,
        body: required(message.body),
        questions,
      },
      ...(followUp.length ? { followUp: followUp.join("\n") } : {}),
    };
  }

  if (message.kind === "carousel") {
    return {
      mode: "interactive",
      content: {
        type: "carousel",
        version: 1,
        body: required(message.body),
        cards: message.cards.map((card) => ({
          body: required(card.body),
          header: { type: "image" as const, source: httpsImage(card.imageUrl) },
          actions: resolveCardActions(message.conversationId, card.choices, card.urlChoices),
        })),
      },
    };
  }

  const location = message.location?.trim();
  const phoneNumber = message.phoneNumber?.trim();
  const url = message.url?.trim();
  if (!location && !phoneNumber && !url) {
    return { mode: "text", body: required(message.body) };
  }
  if (message.endAt && Date.parse(message.endAt) <= Date.parse(message.startAt)) {
    throw new Error("La fin de la réservation doit suivre son début");
  }
  return {
    mode: "interactive",
    content: {
      type: "booking",
      version: 1,
      body: required(message.body),
      ...(message.title?.trim() ? { title: message.title.trim() } : {}),
      booking: {
        startAt: required(message.startAt),
        ...(message.endAt ? { endAt: message.endAt } : {}),
        ...(location ? { location } : {}),
        ...(phoneNumber ? { phoneNumber } : {}),
        ...(url ? { url } : {}),
      },
    },
  };
}

export type CatalogRow = {
  id: string;
  name: string;
  city: string;
  category: string;
  imageUrl?: string;
};

export function presentApprovedCatalog(conversationId: string, rows: readonly CatalogRow[]): RenderedMessage {
  if (rows.length === 0) {
    return {
      mode: "text",
      body: "Aucun établissement actif et approuvé ne correspond à cette recherche dans NEXORA.",
    };
  }
  const withImages = rows.every((row) => typeof row.imageUrl === "string" && /^https:\/\/.+/i.test(row.imageUrl));
  if (withImages) {
    return renderInteractive({
      kind: "carousel",
      conversationId,
      body: "Établissements trouvés dans NEXORA.",
      cards: rows.map((row) => ({
        body: `${row.name} · ${row.city}`,
        imageUrl: row.imageUrl ?? "",
        choices: [{ key: row.id, label: "Choisir" }],
      })),
    });
  }
  return renderInteractive({
    kind: "list",
    conversationId,
    body: "Établissements trouvés dans NEXORA.",
    rows: rows.map((row) => ({
      key: row.id,
      title: row.name,
      description: [row.category, row.city].filter(Boolean).join(" · "),
    })),
  });
}

function required(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Texte requis");
  return trimmed;
}
