//! The category tree. It ships with the service because listings are validated
//! against it; changing it is a code change, not a data change.

use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Category {
    pub slug: &'static str,
    pub name: &'static str,
    pub subcategories: &'static [Subcategory],
}

#[derive(Debug, Serialize)]
pub struct Subcategory {
    pub slug: &'static str,
    pub name: &'static str,
}

const fn sub(slug: &'static str, name: &'static str) -> Subcategory {
    Subcategory { slug, name }
}

pub static CATEGORIES: &[Category] = &[
    Category {
        slug: "auto",
        name: "Auto, moto și ambarcațiuni",
        subcategories: &[
            sub("autoturisme", "Autoturisme"),
            sub("motociclete", "Motociclete"),
            sub("camioane", "Camioane și utilitare"),
            sub("barci", "Bărci"),
            sub("piese", "Piese și accesorii"),
        ],
    },
    Category {
        slug: "imobiliare",
        name: "Imobiliare",
        subcategories: &[
            sub("apartamente", "Apartamente"),
            sub("case", "Case și vile"),
            sub("terenuri", "Terenuri"),
            sub("spatii-comerciale", "Spații comerciale"),
            sub("inchirieri", "Închirieri"),
        ],
    },
    Category {
        slug: "electronice",
        name: "Electronice și electrocasnice",
        subcategories: &[
            sub("telefoane", "Telefoane"),
            sub("laptopuri", "Laptopuri și PC"),
            sub("tv", "TV și audio"),
            sub("console", "Console și jocuri"),
            sub("foto", "Foto și video"),
            sub("electrocasnice", "Electrocasnice"),
        ],
    },
    Category {
        slug: "moda",
        name: "Modă și frumusețe",
        subcategories: &[
            sub("haine", "Haine"),
            sub("incaltaminte", "Încălțăminte"),
            sub("accesorii", "Accesorii"),
            sub("cosmetice", "Cosmetice"),
        ],
    },
    Category {
        slug: "casa",
        name: "Casă și grădină",
        subcategories: &[
            sub("mobilier", "Mobilier"),
            sub("gradina", "Grădină"),
            sub("bricolaj", "Bricolaj și unelte"),
            sub("decoratiuni", "Decorațiuni"),
        ],
    },
    Category {
        slug: "copii",
        name: "Mama și copilul",
        subcategories: &[
            sub("carucioare", "Cărucioare și scaune auto"),
            sub("jucarii", "Jucării"),
            sub("haine-copii", "Haine pentru copii"),
        ],
    },
    Category {
        slug: "sport",
        name: "Sport și timp liber",
        subcategories: &[
            sub("biciclete", "Biciclete"),
            sub("fitness", "Fitness"),
            sub("camping", "Camping și drumeții"),
            sub("carti", "Cărți și muzică"),
            sub("colectie", "Artă și colecții"),
        ],
    },
    Category {
        slug: "animale",
        name: "Animale de companie",
        subcategories: &[
            sub("caini", "Câini"),
            sub("pisici", "Pisici"),
            sub("pasari", "Păsări"),
            sub("accesorii-animale", "Hrană și accesorii"),
        ],
    },
    Category {
        slug: "servicii",
        name: "Servicii",
        subcategories: &[
            sub("constructii", "Construcții și renovări"),
            sub("transport", "Transport"),
            sub("auto-service", "Service auto"),
            sub("curatenie", "Curățenie"),
            sub("meditatii", "Meditații"),
        ],
    },
    Category {
        slug: "locuri-munca",
        name: "Locuri de muncă",
        subcategories: &[
            sub("it", "IT"),
            sub("vanzari", "Vânzări"),
            sub("santiere", "Construcții"),
            sub("administrativ", "Administrativ"),
            sub("horeca", "HoReCa"),
        ],
    },
];

pub fn is_valid(category: &str, subcategory: Option<&str>) -> bool {
    CATEGORIES
        .iter()
        .find(|entry| entry.slug == category)
        .is_some_and(|entry| {
            subcategory.is_none_or(|slug| entry.subcategories.iter().any(|s| s.slug == slug))
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn slugs_are_unique() {
        let categories: HashSet<_> = CATEGORIES.iter().map(|c| c.slug).collect();
        assert_eq!(categories.len(), CATEGORIES.len());
        for category in CATEGORIES {
            let subs: HashSet<_> = category.subcategories.iter().map(|s| s.slug).collect();
            assert_eq!(
                subs.len(),
                category.subcategories.len(),
                "{}",
                category.slug
            );
        }
    }

    #[test]
    fn a_subcategory_must_belong_to_its_category() {
        assert!(is_valid("auto", None));
        assert!(is_valid("auto", Some("autoturisme")));
        assert!(!is_valid("auto", Some("telefoane")));
        assert!(!is_valid("nope", None));
    }
}
