"use strict";

const VALID_CATEGORIES = [
  "Companionship",
  "Teaching",
  "Medical help",
  "Entertainment",
  "Basic support"
];

const VALID_ROLES = ["volunteer", "home_coordinator"];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function cleanString(value, maxLen = 500) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, maxLen);
}

function cleanMultiline(value, maxLen = 1500) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function isValidEmail(email) {
  return typeof email === "string" && EMAIL_REGEX.test(email.trim().toLowerCase());
}

function validateRegister(body) {
  const name = cleanString(body?.name, 100);
  const email = cleanString(body?.email, 160).toLowerCase();
  const password = typeof body?.password === "string" ? body.password : "";
  const role = VALID_ROLES.includes(body?.role) ? body.role : "volunteer";
  const city = cleanString(body?.city, 80);
  const skills = cleanString(body?.skills, 200);

  if (name.length < 2) {
    return { error: "Please enter your full name (at least 2 characters)." };
  }
  if (!isValidEmail(email)) {
    return { error: "Please enter a valid email address." };
  }
  if (password.length < 8) {
    return { error: "Password must be at least 8 characters long." };
  }
  if (password.length > 128) {
    return { error: "Password is too long." };
  }

  return { data: { name, email, password, role, city, skills } };
}

function validateLogin(body) {
  const email = cleanString(body?.email, 160).toLowerCase();
  const password = typeof body?.password === "string" ? body.password : "";

  if (!isValidEmail(email) || !password) {
    return { error: "Please enter both your email address and password." };
  }
  return { data: { email, password } };
}

function validateApplication(body, authUser) {
  const opportunityId = Number(body?.opportunityId);
  const applicantName = cleanString(body?.name || authUser?.name, 100);
  const applicantEmail = cleanString(body?.email || authUser?.email, 160).toLowerCase();
  const phone = cleanString(body?.phone, 40);
  const availability = cleanString(body?.availability || "Flexible", 120);
  const message = cleanMultiline(body?.message, 1000);

  if (!Number.isInteger(opportunityId) || opportunityId <= 0) {
    return { error: "Please select a valid volunteer opportunity." };
  }
  if (applicantName.length < 2) {
    return { error: "Please enter your full name." };
  }
  if (!isValidEmail(applicantEmail)) {
    return { error: "Please enter a valid email address." };
  }

  return {
    data: {
      opportunityId,
      applicantName,
      applicantEmail,
      phone,
      availability,
      message
    }
  };
}

function validateOpportunity(body) {
  const title = cleanString(body?.title, 120);
  const category = cleanString(body?.category, 40);
  const schedule = cleanString(body?.schedule, 80);
  const description = cleanMultiline(body?.description, 1000);
  const hoursPerWeek = Number(body?.hoursPerWeek || 2);
  const spotsTotal = Number(body?.spotsTotal || 4);
  const homeId = body?.homeId ? Number(body.homeId) : null;

  if (title.length < 4) {
    return { error: "Opportunity title must be at least 4 characters." };
  }
  if (!VALID_CATEGORIES.includes(category)) {
    return { error: `Category must be one of: ${VALID_CATEGORIES.join(", ")}.` };
  }
  if (schedule.length < 2) {
    return { error: "Please provide a visit schedule (e.g. Saturdays · 2 hrs)." };
  }
  if (description.length < 15) {
    return { error: "Please write a short description (at least 15 characters)." };
  }
  if (!Number.isFinite(hoursPerWeek) || hoursPerWeek < 0.5 || hoursPerWeek > 40) {
    return { error: "Hours per week must be between 0.5 and 40." };
  }
  if (!Number.isInteger(spotsTotal) || spotsTotal < 1 || spotsTotal > 50) {
    return { error: "Total volunteer spots must be between 1 and 50." };
  }

  return {
    data: {
      title,
      category,
      schedule,
      description,
      hoursPerWeek,
      spotsTotal,
      homeId
    }
  };
}

function validateHomePartnership(body) {
  const homeName = cleanString(body?.homeName, 140);
  const city = cleanString(body?.city, 80);
  const contactName = cleanString(body?.contactName, 100);
  const contactEmail = cleanString(body?.contactEmail, 160).toLowerCase();
  const phone = cleanString(body?.phone, 40);
  const residentsCount = Number(body?.residentsCount || 30);
  const primaryNeeds = cleanString(body?.primaryNeeds || "Companionship", 240);
  const notes = cleanMultiline(body?.notes, 1200);

  if (homeName.length < 3) {
    return { error: "Please enter the name of your old-age home." };
  }
  if (city.length < 2) {
    return { error: "Please enter your city or neighbourhood." };
  }
  if (contactName.length < 2) {
    return { error: "Please enter the coordinator's full name." };
  }
  if (!isValidEmail(contactEmail)) {
    return { error: "Please enter a valid contact email address." };
  }
  if (!Number.isInteger(residentsCount) || residentsCount < 1 || residentsCount > 2000) {
    return { error: "Please enter a realistic resident count." };
  }

  return {
    data: {
      homeName,
      city,
      contactName,
      contactEmail,
      phone,
      residentsCount,
      primaryNeeds,
      notes
    }
  };
}

module.exports = {
  VALID_CATEGORIES,
  cleanString,
  validateRegister,
  validateLogin,
  validateApplication,
  validateOpportunity,
  validateHomePartnership
};
