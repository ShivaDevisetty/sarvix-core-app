// Generated from contract/id-templates.json by web/scripts/vault-vectors.ts. Do not edit.
export const ID_TEMPLATES_DATA = {
  "$comment": "My IDs document templates. Web and Flutter generate code from this file (pnpm --filter web vault:vectors). 'fields' are shown after unlocking; fields with secret: true are encrypted with the view password like the document number. Country entries override the generic type.",
  "version": 1,
  "types": {
    "passport": {
      "label": "Passport",
      "number": "Passport number",
      "expires": true,
      "mrz": true,
      "fields": [
        {
          "key": "nationality",
          "label": "Nationality"
        },
        {
          "key": "placeOfIssue",
          "label": "Place of issue"
        },
        {
          "key": "fileNumber",
          "label": "File number",
          "secret": true
        }
      ]
    },
    "visa": {
      "label": "Visa",
      "number": "Visa number",
      "expires": true,
      "mrz": true,
      "fields": [
        {
          "key": "visaType",
          "label": "Visa type"
        },
        {
          "key": "entries",
          "label": "Entries"
        },
        {
          "key": "stayDays",
          "label": "Length of stay"
        }
      ]
    },
    "driving_licence": {
      "label": "Driving licence",
      "number": "Licence number",
      "expires": true,
      "fields": [
        {
          "key": "classes",
          "label": "Vehicle classes"
        },
        {
          "key": "restrictions",
          "label": "Restrictions"
        }
      ]
    },
    "national_id": {
      "label": "National ID",
      "number": "ID number",
      "expires": true,
      "mrz": true,
      "fields": []
    },
    "tax_id": {
      "label": "Tax ID",
      "number": "Tax number",
      "expires": false,
      "fields": []
    },
    "residence_permit": {
      "label": "Residence permit",
      "number": "Permit number",
      "expires": true,
      "mrz": true,
      "fields": [
        {
          "key": "permitType",
          "label": "Permit type"
        },
        {
          "key": "employer",
          "label": "Sponsor or employer"
        }
      ]
    },
    "work_permit": {
      "label": "Work permit",
      "number": "Permit number",
      "expires": true,
      "fields": [
        {
          "key": "employer",
          "label": "Employer"
        },
        {
          "key": "occupation",
          "label": "Occupation"
        }
      ]
    },
    "immigration": {
      "label": "Immigration document",
      "number": "Document number",
      "expires": true,
      "fields": [
        {
          "key": "category",
          "label": "Category"
        },
        {
          "key": "caseNumber",
          "label": "Case or file number",
          "secret": true
        }
      ]
    },
    "health_insurance": {
      "label": "Health insurance card",
      "number": "Member number",
      "expires": true,
      "fields": [
        {
          "key": "provider",
          "label": "Insurer"
        },
        {
          "key": "plan",
          "label": "Plan"
        },
        {
          "key": "groupNumber",
          "label": "Group or policy number",
          "secret": true
        }
      ]
    },
    "voter_id": {
      "label": "Voter ID",
      "number": "Voter ID number",
      "expires": false,
      "fields": [
        {
          "key": "constituency",
          "label": "Constituency"
        }
      ]
    },
    "birth_certificate": {
      "label": "Birth certificate",
      "number": "Registration number",
      "expires": false,
      "fields": [
        {
          "key": "placeOfBirth",
          "label": "Place of birth"
        }
      ]
    },
    "membership": {
      "label": "Membership card",
      "number": "Membership number",
      "expires": true,
      "fields": [
        {
          "key": "organisation",
          "label": "Organisation"
        },
        {
          "key": "tier",
          "label": "Tier"
        }
      ]
    },
    "other": {
      "label": "Other document",
      "number": "Document number",
      "expires": true,
      "fields": []
    }
  },
  "countries": {
    "IN": {
      "name": "India",
      "alpha3": "IND",
      "types": {
        "national_id": {
          "label": "Aadhaar",
          "number": "Aadhaar number",
          "pattern": "^\\d{12}$",
          "expires": false,
          "mrz": false
        },
        "tax_id": {
          "label": "PAN card",
          "number": "PAN",
          "pattern": "^[A-Z]{5}\\d{4}[A-Z]$"
        },
        "voter_id": {
          "label": "Voter ID (EPIC)",
          "number": "EPIC number",
          "pattern": "^[A-Z]{3}\\d{7}$"
        },
        "driving_licence": {
          "label": "Driving licence",
          "number": "DL number"
        }
      }
    },
    "US": {
      "name": "United States",
      "alpha3": "USA",
      "types": {
        "tax_id": {
          "label": "Social Security card",
          "number": "SSN",
          "pattern": "^\\d{3}-?\\d{2}-?\\d{4}$"
        },
        "national_id": {
          "label": "State ID",
          "number": "ID number",
          "mrz": false
        },
        "residence_permit": {
          "label": "Permanent resident card",
          "number": "USCIS number"
        }
      }
    },
    "GB": {
      "name": "United Kingdom",
      "alpha3": "GBR",
      "types": {
        "tax_id": {
          "label": "National Insurance number",
          "number": "NI number",
          "pattern": "^[A-Z]{2}\\d{6}[A-D]$"
        },
        "residence_permit": {
          "label": "Biometric residence permit",
          "number": "BRP number"
        },
        "health_insurance": {
          "label": "NHS number",
          "number": "NHS number",
          "pattern": "^\\d{3} ?\\d{3} ?\\d{4}$",
          "expires": false
        }
      }
    },
    "CA": {
      "name": "Canada",
      "alpha3": "CAN",
      "types": {
        "tax_id": {
          "label": "Social Insurance Number",
          "number": "SIN",
          "pattern": "^\\d{3} ?\\d{3} ?\\d{3}$"
        },
        "residence_permit": {
          "label": "Permanent resident card",
          "number": "PR card number"
        },
        "health_insurance": {
          "label": "Provincial health card",
          "number": "Health card number"
        }
      }
    },
    "AU": {
      "name": "Australia",
      "alpha3": "AUS",
      "types": {
        "tax_id": {
          "label": "Tax File Number",
          "number": "TFN",
          "pattern": "^\\d{3} ?\\d{3} ?\\d{2,3}$"
        },
        "health_insurance": {
          "label": "Medicare card",
          "number": "Medicare number"
        }
      }
    },
    "NZ": {
      "name": "New Zealand",
      "alpha3": "NZL",
      "types": {
        "tax_id": {
          "label": "IRD number",
          "number": "IRD number",
          "pattern": "^\\d{2,3}-?\\d{3}-?\\d{3}$"
        }
      }
    },
    "AE": {
      "name": "United Arab Emirates",
      "alpha3": "ARE",
      "types": {
        "national_id": {
          "label": "Emirates ID",
          "number": "Emirates ID number",
          "pattern": "^784-?\\d{4}-?\\d{7}-?\\d$"
        },
        "residence_permit": {
          "label": "Residence visa",
          "number": "File number"
        }
      }
    },
    "SA": {
      "name": "Saudi Arabia",
      "alpha3": "SAU",
      "types": {
        "national_id": {
          "label": "National ID",
          "number": "ID number",
          "pattern": "^1\\d{9}$"
        },
        "residence_permit": {
          "label": "Iqama",
          "number": "Iqama number",
          "pattern": "^2\\d{9}$"
        }
      }
    },
    "SG": {
      "name": "Singapore",
      "alpha3": "SGP",
      "types": {
        "national_id": {
          "label": "NRIC",
          "number": "NRIC number",
          "pattern": "^[STFGM]\\d{7}[A-Z]$"
        },
        "work_permit": {
          "label": "Employment Pass",
          "number": "FIN"
        }
      }
    },
    "MY": {
      "name": "Malaysia",
      "alpha3": "MYS",
      "types": {
        "national_id": {
          "label": "MyKad",
          "number": "MyKad number",
          "pattern": "^\\d{6}-?\\d{2}-?\\d{4}$",
          "expires": false
        }
      }
    },
    "DE": {
      "name": "Germany",
      "alpha3": "D",
      "types": {
        "national_id": {
          "label": "Personalausweis",
          "number": "ID card number"
        },
        "tax_id": {
          "label": "Steuer-ID",
          "number": "Tax ID",
          "pattern": "^\\d{11}$"
        },
        "residence_permit": {
          "label": "Aufenthaltstitel",
          "number": "Permit number"
        }
      }
    },
    "FR": {
      "name": "France",
      "alpha3": "FRA",
      "types": {
        "national_id": {
          "label": "Carte nationale d'identité",
          "number": "ID card number"
        },
        "health_insurance": {
          "label": "Carte Vitale",
          "number": "Social security number",
          "expires": false
        }
      }
    },
    "IE": {
      "name": "Ireland",
      "alpha3": "IRL",
      "types": {
        "tax_id": {
          "label": "PPS number",
          "number": "PPSN",
          "pattern": "^\\d{7}[A-Z]{1,2}$"
        },
        "residence_permit": {
          "label": "Irish Residence Permit",
          "number": "IRP number"
        }
      }
    },
    "JP": {
      "name": "Japan",
      "alpha3": "JPN",
      "types": {
        "national_id": {
          "label": "My Number card",
          "number": "Individual number",
          "pattern": "^\\d{12}$"
        },
        "residence_permit": {
          "label": "Residence card",
          "number": "Card number"
        }
      }
    },
    "ZA": {
      "name": "South Africa",
      "alpha3": "ZAF",
      "types": {
        "national_id": {
          "label": "Smart ID card",
          "number": "ID number",
          "pattern": "^\\d{13}$"
        }
      }
    }
  }
} as const;
