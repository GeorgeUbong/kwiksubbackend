import swaggerJSDoc from 'swagger-jsdoc';

const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Kwiksub API',
      version: '1.0.0',
      description:
        'Authentication, Paystack bank-transfer wallet top-ups, and Nellobyte VTU services. See the client integration guide for the end-to-end flow.',
    },
    servers: [
      {
        url: process.env.API_BASE_URL ?? 'http://localhost:3000',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            message: { type: 'string' },
            errors: {
              type: 'object',
              additionalProperties: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        User: {
          type: 'object',
          required: ['id', 'name', 'email', 'phone', 'role'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            email: { type: 'string', format: 'email', nullable: true },
            phone: { type: 'string' },
            role: { type: 'string', enum: ['USER', 'ADMIN'] },
          },
        },
        SignupRequest: {
          type: 'object',
          required: ['name', 'email', 'phone', 'password'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 100 },
            email: { type: 'string', format: 'email' },
            phone: {
              type: 'string',
              pattern: '^(0\\d{10}|234\\d{10}|\\+234\\d{10})$',
            },
            password: {
              type: 'string',
              minLength: 8,
              description: 'At least 8 characters and no more than 72 UTF-8 bytes.',
            },
          },
        },
        LoginRequest: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 1 },
          },
        },
        RefreshRequest: {
          type: 'object',
          required: ['refreshToken'],
          properties: { refreshToken: { type: 'string' } },
        },
        TokenResponse: {
          type: 'object',
          required: ['user', 'accessToken', 'refreshToken'],
          properties: {
            user: { $ref: '#/components/schemas/User' },
            accessToken: { type: 'string' },
            refreshToken: { type: 'string' },
          },
        },
        TokenPairResponse: {
          type: 'object',
          required: ['accessToken', 'refreshToken'],
          properties: {
            accessToken: { type: 'string' },
            refreshToken: { type: 'string' },
          },
        },
        ProviderCatalogueResponse: {
          type: 'object',
          description:
            'Raw JSON catalogue returned by Nellobyte. Catalogue properties vary by service; use provider IDs and product codes from the current response as strings.',
          additionalProperties: true,
        },
        BankTransferTopupRequest: {
          type: 'object',
          required: ['amount'],
          properties: {
            amount: {
              type: 'string',
              pattern: '^\\d+(\\.\\d{1,2})?$',
              description: 'Amount in Naira, from 100.00 through 1000.00.',
              example: '500.00',
            },
          },
        },
        Payment: {
          type: 'object',
          required: ['amount', 'amountKobo', 'reference', 'status'],
          properties: {
            bankName: { type: 'string', nullable: true },
            accountNumber: { type: 'string', nullable: true },
            accountName: { type: 'string', nullable: true },
            amount: { type: 'string', description: 'Top-up amount in NGN, formatted to two decimal places.' },
            amountKobo: { type: 'integer', description: 'Exact amount sent to Paystack in kobo.' },
            reference: { type: 'string', format: 'uuid' },
            expiresAt: { type: 'string', format: 'date-time', nullable: true },
            status: { type: 'string', enum: ['PENDING', 'SUCCESS', 'FAILED', 'EXPIRED'] },
          },
        },
        PaymentResponse: {
          type: 'object',
          required: ['success', 'data'],
          properties: {
            success: { type: 'boolean', example: true },
            data: { $ref: '#/components/schemas/Payment' },
          },
        },
        DataPurchaseRequest: {
          type: 'object',
          required: ['reference', 'network', 'plan', 'mobile_number'],
          description:
            'Use a new UUID reference per purchase. To safely repeat a request, resend the same reference and identical payload.',
          properties: {
            reference: {
              type: 'string',
              format: 'uuid',
              description: 'Client-generated unique purchase key; reuse only for an identical retry.',
            },
            network: { type: 'string', description: 'Provider NETWORK_ID from /api/data/networks' },
            plan: { type: 'string', description: 'Provider PRODUCT_CODE from /api/data/plans' },
            mobile_number: { type: 'string', pattern: '^(0\\d{10}|234\\d{10}|\\+234\\d{10})$' },
          },
        },
        AirtimePurchaseRequest: {
          type: 'object',
          required: ['reference', 'network', 'amount', 'mobile_number'],
          description:
            'Use a new UUID reference per purchase. Server checks the selected network limits and charges the wallet.',
          properties: {
            reference: { type: 'string', format: 'uuid' },
            network: { type: 'string', description: 'Provider NETWORK_ID from /api/airtime/networks' },
            amount: { type: 'number', exclusiveMinimum: 0, maximum: 50000 },
            mobile_number: { type: 'string', pattern: '^(0\\d{10}|234\\d{10}|\\+234\\d{10})$' },
          },
        },
        EducationPinRequest: {
          type: 'object',
          required: ['reference', 'network', 'value', 'quantity'],
          description: 'Use a new UUID reference per purchase.',
          properties: {
            reference: { type: 'string', format: 'uuid' },
            network: { type: 'string', description: 'Provider network ID from /api/education/epin/networks' },
            value: { type: 'string', description: 'Available denomination from /api/education/epin/values' },
            quantity: { type: 'integer', minimum: 1, maximum: 100 },
          },
        },
        ElectricityPurchaseRequest: {
          type: 'object',
          required: ['reference', 'disco_name', 'amount', 'meter_number', 'MeterType', 'phone_number'],
          description:
            'Use a new UUID reference per purchase. The server validates the meter and checks amount limits before debiting.',
          properties: {
            reference: { type: 'string', format: 'uuid' },
            disco_name: { type: 'string', description: 'Provider ID from /api/electricity/discos' },
            amount: { type: 'number', exclusiveMinimum: 0, maximum: 50000 },
            meter_number: { type: 'string', pattern: '^\\d{6,20}$' },
            MeterType: { type: 'string' },
            phone_number: { type: 'string', pattern: '^(0\\d{10}|234\\d{10}|\\+234\\d{10})$' },
          },
        },
        CablePurchaseRequest: {
          type: 'object',
          required: ['reference', 'cablename', 'cableplan', 'smart_card_number', 'mobile_number'],
          description:
            'Use a new UUID reference per purchase. The server verifies the smart card and looks up the package price before debiting.',
          properties: {
            reference: { type: 'string', format: 'uuid' },
            cablename: { type: 'string', description: 'Provider TV_ID from /api/cable/providers' },
            cableplan: { type: 'string', description: 'Provider PACKAGE_ID from /api/cable/packages' },
            smart_card_number: { type: 'string', pattern: '^\\d{6,20}$' },
            mobile_number: { type: 'string', pattern: '^(0\\d{10}|234\\d{10}|\\+234\\d{10})$' },
          },
        },
        VtuTransaction: {
          type: 'object',
          required: ['id', 'userId', 'reference', 'type', 'status', 'amount'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            userId: { type: 'string', format: 'uuid' },
            reference: { type: 'string', format: 'uuid' },
            type: { type: 'string', enum: ['DATA', 'AIRTIME', 'ELECTRICITY', 'CABLE', 'EDUCATION'] },
            status: { type: 'string', enum: ['PENDING', 'SUCCESS', 'FAILED', 'REVERSED'] },
            amount: { type: 'string', example: '100.00' },
            providerReference: { type: 'string', nullable: true },
          },
        },
        PaystackWebhookReceipt: {
          type: 'object',
          required: ['success', 'received', 'result'],
          properties: {
            success: { type: 'boolean', example: true },
            received: { type: 'boolean', example: true },
            result: { type: 'string', enum: ['credited', 'duplicate', 'ignored', 'failed'] },
          },
        },
      },
    },
  },
  apis: ['./src/routes/*.ts', './src/index.ts'],
};

export const swaggerSpec = swaggerJSDoc(options);
