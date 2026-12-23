import { type Profile } from "@prisma/client";
import { insertParametersIntoLocale } from "~/lib/utils/i18n";
import {
  getCompiledMailTemplate,
  mailer,
  mailerOptions,
} from "~/mailer.server";
import { prismaClient } from "~/prisma.server";

export async function createProfile(user: {
  id: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  academicTitle?: string | null;
  termsAccepted: boolean;
}) {
  const initialProfile = {
    id: user.id,
    email: user.email,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    academicTitle: user.academicTitle || null, // Set to null if not set
    termsAccepted: user.termsAccepted,
  };
  // Creates the profile and its corrsponding profileVisibility with default values defined in prisma.schema
  const profile = await prismaClient.profile.create({
    select: {
      id: true,
      username: true,
      firstName: true,
      email: true,
    },
    data: {
      profileVisibility: {
        create: {},
      },
      notificationSettings: {
        create: {},
      },
      ...initialProfile,
    },
  });
  return profile;
}

export async function sendWelcomeMail(options: {
  profile: Pick<Profile, "firstName" | "email">;
  locales: {
    mail: {
      subject: { de: string; en: string };
    };
  };
}) {
  const { profile, locales } = options;
  const subject = {
    de: insertParametersIntoLocale(locales.mail.subject.de, {
      firstName: profile.firstName,
    }),
    en: insertParametersIntoLocale(locales.mail.subject.en, {
      firstName: profile.firstName,
    }),
  };
  const sender = process.env.SYSTEM_MAIL_SENDER;
  const recipient = profile.email;
  const textTemplatePath = "mail-templates/welcome/text.hbs";
  const htmlTemplatePath = "mail-templates/welcome/html.hbs";

  const content = {
    headline: subject,
    firstName: profile.firstName,
    email: profile.email,
    url: process.env.COMMUNITY_BASE_URL,
    supportMail: process.env.SUPPORT_MAIL,
    contact: {
      firstName: process.env.CONTACT_PERSON_FIRST_NAME,
      url: process.env.CONTACT_PERSON_URL,
    },
  };

  const text = getCompiledMailTemplate<typeof textTemplatePath>(
    textTemplatePath,
    content,
    "text"
  );
  const html = getCompiledMailTemplate<typeof htmlTemplatePath>(
    htmlTemplatePath,
    content,
    "html"
  );
  await mailer(
    mailerOptions,
    sender,
    recipient,
    `${subject.de} | ${subject.en}`,
    text,
    html
  );
}
