import type { BusinessKind, Fact, Hours, Locale } from '@antesala/contracts';

type Text = Record<Locale, string>;

interface Template {
  name: string;
  timeZone: string;
  phone: string;
  address: Text;
  hours: Hours;
  staff: { name: string; role: Text; services: string[] }[];
  services: { key: string; name: Text; minutes: number; priceCents: number; keywords: Record<Locale, string[]> }[];
  facts: { topic: Text; answer: Text }[];
}

const week = (open: number, close: number, saturday?: [number, number]): Hours => [
  ...[1, 2, 3, 4, 5].map((day) => ({ day, open: open * 60, close: close * 60 })),
  ...(saturday ? [{ day: 6, open: saturday[0] * 60, close: saturday[1] * 60 }] : []),
];

/** Invented businesses. Names, people, prices and phone numbers are examples. */
export const TEMPLATES: Record<BusinessKind, Template> = {
  clinic: {
    name: 'Dental Jacaranda',
    timeZone: 'America/Guatemala',
    phone: '+502 5555 0142',
    address: { en: '14 Las Flores Street, zone 10, second floor', es: 'Calle Las Flores 14, zona 10, segundo nivel' },
    hours: week(8, 18, [8, 13]),
    staff: [
      { name: 'Dra. Paula Rivas', role: { en: 'General dentist', es: 'Odontología general' }, services: ['cleaning', 'checkup', 'filling', 'pain'] },
      { name: 'Dr. Mateo Solís', role: { en: 'General dentist', es: 'Odontología general' }, services: ['checkup', 'filling', 'pain', 'whitening'] },
      { name: 'Dra. Irene Tzul', role: { en: 'Orthodontist', es: 'Ortodoncia' }, services: ['braces', 'cleaning'] },
    ],
    services: [
      { key: 'cleaning', name: { en: 'Dental cleaning', es: 'Limpieza dental' }, minutes: 60, priceCents: 4500, keywords: { en: ['cleaning', 'clean', 'tartar'], es: ['limpieza', 'limpiar', 'sarro'] } },
      { key: 'checkup', name: { en: 'Check-up', es: 'Revisión general' }, minutes: 30, priceCents: 2500, keywords: { en: ['checkup', 'check-up', 'check up', 'exam', 'review'], es: ['revision', 'chequeo', 'consulta', 'evaluacion'] } },
      { key: 'filling', name: { en: 'Filling', es: 'Relleno' }, minutes: 60, priceCents: 5500, keywords: { en: ['filling', 'cavity', 'cavities'], es: ['relleno', 'caries', 'empaste'] } },
      { key: 'pain', name: { en: 'Toothache visit', es: 'Cita por dolor' }, minutes: 30, priceCents: 3000, keywords: { en: ['toothache', 'pain', 'hurts', 'broken tooth'], es: ['dolor', 'duele', 'muela', 'se me quebro', 'diente quebrado'] } },
      { key: 'braces', name: { en: 'Braces adjustment', es: 'Ajuste de frenos' }, minutes: 30, priceCents: 3500, keywords: { en: ['braces', 'orthodontist', 'orthodontics', 'aligner'], es: ['frenos', 'brackets', 'ortodoncia', 'alineador'] } },
      { key: 'whitening', name: { en: 'Whitening', es: 'Blanqueamiento' }, minutes: 90, priceCents: 14000, keywords: { en: ['whitening', 'whiten', 'whiter'], es: ['blanqueamiento', 'blanquear', 'blancos'] } },
    ],
    facts: [
      { topic: { en: 'Parking', es: 'Parqueo' }, answer: { en: 'There is free parking for patients in the basement. Take the entrance on Las Flores Street.', es: 'Hay parqueo gratis para pacientes en el sótano. La entrada está sobre la Calle Las Flores.' } },
      { topic: { en: 'Payment', es: 'Formas de pago' }, answer: { en: 'You can pay by card, cash or bank transfer. Cards have no extra charge.', es: 'Puedes pagar con tarjeta, efectivo o transferencia. La tarjeta no tiene recargo.' } },
      { topic: { en: 'Insurance', es: 'Seguro' }, answer: { en: 'We do not bill insurers directly. We give you an itemised invoice so you can ask for a refund.', es: 'No cobramos directo al seguro. Te damos una factura detallada para que pidas tu reembolso.' } },
      { topic: { en: 'Children', es: 'Niños' }, answer: { en: 'We see children from 4 years old. An adult has to stay with them.', es: 'Atendemos a niños desde los 4 años. Un adulto debe acompañarlos.' } },
    ],
  },
  salon: {
    name: 'Salón Obsidiana',
    timeZone: 'America/Mexico_City',
    phone: '+52 55 5555 0118',
    address: { en: '88 Olmo Avenue, Roma Norte', es: 'Avenida Olmo 88, Roma Norte' },
    hours: week(10, 19, [9, 17]),
    staff: [
      { name: 'Renata Lugo', role: { en: 'Colourist', es: 'Colorista' }, services: ['colour', 'cut', 'treatment'] },
      { name: 'Bruno Ascencio', role: { en: 'Stylist', es: 'Estilista' }, services: ['cut', 'beard', 'styling'] },
      { name: 'Yuri Campos', role: { en: 'Nails and brows', es: 'Uñas y cejas' }, services: ['nails', 'brows'] },
    ],
    services: [
      { key: 'cut', name: { en: 'Haircut', es: 'Corte de cabello' }, minutes: 45, priceCents: 2200, keywords: { en: ['haircut', 'cut', 'trim'], es: ['corte', 'cortar', 'cortarme', 'despunte'] } },
      { key: 'colour', name: { en: 'Full colour', es: 'Color completo' }, minutes: 120, priceCents: 7800, keywords: { en: ['colour', 'color', 'dye', 'highlights'], es: ['color', 'tinte', 'mechas', 'teñir'] } },
      { key: 'treatment', name: { en: 'Moisture treatment', es: 'Tratamiento hidratante' }, minutes: 60, priceCents: 4000, keywords: { en: ['treatment', 'moisture', 'keratin'], es: ['tratamiento', 'hidratacion', 'keratina'] } },
      { key: 'styling', name: { en: 'Event styling', es: 'Peinado para evento' }, minutes: 60, priceCents: 4500, keywords: { en: ['styling', 'updo', 'wedding', 'event'], es: ['peinado', 'boda', 'evento'] } },
      { key: 'beard', name: { en: 'Beard trim', es: 'Arreglo de barba' }, minutes: 30, priceCents: 1400, keywords: { en: ['beard', 'shave'], es: ['barba', 'rasurar', 'afeitar'] } },
      { key: 'nails', name: { en: 'Manicure', es: 'Manicura' }, minutes: 60, priceCents: 2600, keywords: { en: ['nails', 'manicure', 'gel'], es: ['unas', 'manicura', 'manicure', 'gelish'] } },
      { key: 'brows', name: { en: 'Brow shaping', es: 'Diseño de cejas' }, minutes: 30, priceCents: 1600, keywords: { en: ['brows', 'eyebrows', 'eyebrow'], es: ['cejas', 'ceja'] } },
    ],
    facts: [
      { topic: { en: 'Late arrival', es: 'Llegar tarde' }, answer: { en: 'We hold your chair for 15 minutes. After that we may have to move your appointment.', es: 'Te guardamos el lugar 15 minutos. Después es posible que tengamos que mover tu cita.' } },
      { topic: { en: 'Payment', es: 'Formas de pago' }, answer: { en: 'We take cards, cash and transfers.', es: 'Aceptamos tarjeta, efectivo y transferencia.' } },
      { topic: { en: 'Allergy test', es: 'Prueba de alergia' }, answer: { en: 'For a first colour we ask you to come 48 hours before for a free skin test.', es: 'Si es tu primer color, te pedimos venir 48 horas antes para una prueba de piel gratis.' } },
      { topic: { en: 'Pets', es: 'Mascotas' }, answer: { en: 'Small dogs are welcome if they stay in a carrier.', es: 'Los perros pequeños son bienvenidos si se quedan en su transportadora.' } },
    ],
  },
  garage: {
    name: 'Taller Tornavía',
    timeZone: 'America/Bogota',
    phone: '+57 601 555 0176',
    address: { en: '52 Industrial Road, gate 3', es: 'Carrera Industrial 52, portón 3' },
    hours: week(7, 17, [8, 12]),
    staff: [
      { name: 'Nelson Prada', role: { en: 'General mechanic', es: 'Mecánica general' }, services: ['oil', 'brakes', 'inspection'] },
      { name: 'Aura Benítez', role: { en: 'Diagnostics', es: 'Diagnóstico' }, services: ['diagnosis', 'inspection', 'battery'] },
      { name: 'Iván Cortés', role: { en: 'Tyres and alignment', es: 'Llantas y alineación' }, services: ['tyres', 'oil', 'battery'] },
    ],
    services: [
      { key: 'oil', name: { en: 'Oil change', es: 'Cambio de aceite' }, minutes: 45, priceCents: 5200, keywords: { en: ['oil'], es: ['aceite'] } },
      { key: 'brakes', name: { en: 'Brake service', es: 'Servicio de frenos' }, minutes: 120, priceCents: 9500, keywords: { en: ['brake', 'brakes', 'squeak'], es: ['freno', 'frenos', 'rechina'] } },
      { key: 'inspection', name: { en: 'General inspection', es: 'Revisión general' }, minutes: 60, priceCents: 3000, keywords: { en: ['inspection', 'check-up', 'checkup', 'trip'], es: ['revision', 'chequeo', 'viaje'] } },
      { key: 'diagnosis', name: { en: 'Computer diagnosis', es: 'Diagnóstico por computadora' }, minutes: 60, priceCents: 3500, keywords: { en: ['diagnosis', 'engine light', 'warning light', 'scan'], es: ['diagnostico', 'luz del motor', 'check engine', 'escaner', 'testigo'] } },
      { key: 'battery', name: { en: 'Battery change', es: 'Cambio de batería' }, minutes: 30, priceCents: 9000, keywords: { en: ['battery', "won't start", 'wont start'], es: ['bateria', 'no enciende', 'no arranca'] } },
      { key: 'tyres', name: { en: 'Tyres and alignment', es: 'Llantas y alineación' }, minutes: 90, priceCents: 6000, keywords: { en: ['tyre', 'tyres', 'tire', 'tires', 'alignment', 'puncture'], es: ['llanta', 'llantas', 'alineacion', 'balanceo', 'ponchada', 'pinchada'] } },
    ],
    facts: [
      { topic: { en: 'Tow truck', es: 'Grúa' }, answer: { en: 'We do not have our own tow truck, but we receive cars that arrive on one during opening hours.', es: 'No tenemos grúa propia, pero recibimos carros que llegan en grúa durante el horario.' } },
      { topic: { en: 'Warranty', es: 'Garantía' }, answer: { en: 'Labour has a 6-month warranty. Parts keep the warranty of their maker.', es: 'La mano de obra tiene 6 meses de garantía. Los repuestos conservan la garantía del fabricante.' } },
      { topic: { en: 'Payment', es: 'Formas de pago' }, answer: { en: 'You can pay by card, cash or transfer when you pick up the car.', es: 'Puedes pagar con tarjeta, efectivo o transferencia al recoger el carro.' } },
      { topic: { en: 'Waiting room', es: 'Sala de espera' }, answer: { en: 'There is a waiting room with Wi-Fi and coffee.', es: 'Hay sala de espera con wifi y café.' } },
    ],
  },
};

export const localFacts = (kind: BusinessKind, locale: Locale): Fact[] =>
  TEMPLATES[kind].facts.map((f) => ({ topic: f.topic[locale], answer: f.answer[locale] }));

export const SAMPLE_PEOPLE = [
  'Lucía Marroquín', 'Andrés Chávez', 'Noemí Batres', 'Óscar Pineda', 'Fernanda Ruano', 'Jorge Illescas', 'Karla Méndez', 'Samuel Ortiz',
  'Beatriz Lemus', 'Diego Arriola', 'Valeria Sosa', 'Emilio Farfán', 'Teresa Coyoy', 'Hugo Barahona', 'Mónica Alvarado', 'Rubén Saravia',
];
