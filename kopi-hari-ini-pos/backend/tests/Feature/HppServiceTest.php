<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Setting;
use App\Models\User;
use App\Services\HppService;
use App\Services\StockService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class HppServiceTest extends TestCase
{
    use RefreshDatabase;

    private HppService $hpp;
    private StockService $stock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->hpp   = new HppService();
        $this->stock = new StockService($this->hpp);

        Setting::create(['key' => 'hpp_method', 'value' => 'weighted_average']);
        Setting::create(['key' => 'tax_percent', 'value' => '10']);
    }

    private function makeProduct(array $attrs = []): Product
    {
        $category = Category::factory()->create();
        $product  = Product::create(array_merge([
            'category_id'   => $category->id,
            'sku'           => 'TEST-' . rand(1000, 9999),
            'name'          => 'Test Product',
            'unit'          => 'pcs',
            'selling_price' => 30000,
        ], $attrs));

        Product::where('id', $product->id)->update([
            'current_cost' => $attrs['current_cost'] ?? 0,
            'stock_qty'    => $attrs['stock_qty'] ?? 0,
        ]);

        return $product->fresh();
    }

    // FR-08: HPP rata-rata tertimbang dari stok nol

    #[\PHPUnit\Framework\Attributes\Test]
    public function weighted_average_from_zero_stock_equals_incoming_cost(): void
    {
        $result = $this->hpp->calculateWeightedAverage(0, 14800, 20, 14200);
        $this->assertEquals(14200, $result);
    }

    #[\PHPUnit\Framework\Attributes\Test]
    public function weighted_average_with_existing_stock_uses_formula(): void
    {
        // ((10 x 15400) + (20 x 14200)) / 30 = 14600
        $result = $this->hpp->calculateWeightedAverage(10, 15400, 20, 14200);
        $this->assertEquals(14600, $result);
    }

    #[\PHPUnit\Framework\Attributes\Test]
    public function weighted_average_rounds_half_up(): void
    {
        // (10000 + 10001) / 2 = 10000.5 => 10001
        $result = $this->hpp->calculateWeightedAverage(1, 10000, 1, 10001);
        $this->assertEquals(10001, $result);
    }

    // FR-04: Restock mencatat HPP baru

    #[\PHPUnit\Framework\Attributes\Test]
    public function restock_updates_stock_and_cost(): void
    {
        $user    = User::factory()->create(['role' => 'admin']);
        $product = $this->makeProduct(['current_cost' => 15400, 'stock_qty' => 10]);

        \Illuminate\Support\Facades\DB::transaction(function () use ($product, $user) {
            $product = Product::where('id', $product->id)->lockForUpdate()->first();
            $this->stock->recordRestock($product, 20, 14200, null, null, $user->id);
        });

        $product->refresh();
        $this->assertEquals(30, $product->stock_qty);
        $this->assertEquals(14600, $product->current_cost);
    }

    #[\PHPUnit\Framework\Attributes\Test]
    public function restock_endpoint_persists_restock_batch_and_movement(): void
    {
        $admin   = User::factory()->create(['role' => 'admin']);
        $product = $this->makeProduct(['current_cost' => 15400, 'stock_qty' => 10]);

        $response = $this->actingAs($admin, 'sanctum')->postJson('/api/restocks', [
            'product_id' => $product->id,
            'qty'        => 5,
            'unit_cost'  => 14000,
        ]);

        $response->assertCreated();
        $this->assertDatabaseHas('restocks', [
            'id'         => $response->json('data.id'),
            'product_id' => $product->id,
            'user_id'    => $admin->id,
            'unit_cost'  => 14000,
        ]);
        $this->assertDatabaseHas('stock_batches', [
            'restock_id' => $response->json('data.id'),
            'product_id' => $product->id,
            'qty_in'     => 5,
        ]);
        $this->assertDatabaseHas('stock_movements', [
            'reference_type' => 'Restock',
            'reference_id'   => $response->json('data.id'),
            'type'           => 'restock',
        ]);
        $this->assertEquals(15, $product->fresh()->stock_qty);
    }

    // FR-13: Stok terpotong setelah checkout

    #[\PHPUnit\Framework\Attributes\Test]
    public function checkout_deducts_stock_and_creates_movement(): void
    {
        $user    = User::factory()->create(['role' => 'kasir']);
        $product = $this->makeProduct(['current_cost' => 11400, 'stock_qty' => 48, 'selling_price' => 22000]);

        $tx = \App\Models\Transaction::create([
            'invoice_no'     => 'TRX-TEST-0001',
            'user_id'        => $user->id,
            'subtotal'       => 0,
            'tax_amount'     => 0,
            'total'          => 0,
            'payment_method' => 'tunai',
            'paid_amount'    => 0,
            'change_amount'  => 0,
            'total_cogs'     => 0,
            'gross_profit'   => 0,
            'occurred_at'    => now(),
        ]);

        \Illuminate\Support\Facades\DB::transaction(function () use ($product, $user, $tx) {
            $lockedProduct = Product::where('id', $product->id)->lockForUpdate()->first();
            $this->stock->deductForSale($lockedProduct, 2, $user->id, $tx);
        });

        $product->refresh();
        $this->assertEquals(46, $product->stock_qty);

        $movement = \App\Models\StockMovement::where('product_id', $product->id)
            ->where('type', 'sale')->first();
        $this->assertNotNull($movement);
        $this->assertEquals(-2, $movement->qty_change);
        $this->assertEquals(46, $movement->qty_after);
    }

    #[\PHPUnit\Framework\Attributes\Test]
    public function checkout_persists_negative_profit_when_cost_exceeds_selling_price(): void
    {
        $user    = User::factory()->create(['role' => 'kasir']);
        $product = $this->makeProduct(['current_cost' => 100000, 'stock_qty' => 5, 'selling_price' => 30000]);

        $response = $this->actingAs($user, 'sanctum')->postJson('/api/transactions', [
            'payment_method' => 'tunai',
            'paid_amount'    => 33000,
            'items'          => [['product_id' => $product->id, 'qty' => 1]],
        ]);

        $response->assertCreated();
        $transactionId = $response->json('data.id');

        $this->assertDatabaseHas('transaction_items', [
            'transaction_id' => $transactionId,
            'line_profit'    => -70000,
        ]);
        $this->assertDatabaseHas('transactions', [
            'id'           => $transactionId,
            'gross_profit' => -67000,
        ]);
    }

    // FR-08: Penolakan stok kurang

    #[\PHPUnit\Framework\Attributes\Test]
    public function checkout_throws_when_stock_insufficient(): void
    {
        $user    = User::factory()->create(['role' => 'kasir']);
        $product = $this->makeProduct(['current_cost' => 7200, 'stock_qty' => 8, 'selling_price' => 15000]);

        $tx = \App\Models\Transaction::create([
            'invoice_no'     => 'TRX-TEST-0002',
            'user_id'        => $user->id,
            'subtotal'       => 0,
            'tax_amount'     => 0,
            'total'          => 0,
            'payment_method' => 'tunai',
            'paid_amount'    => 0,
            'change_amount'  => 0,
            'total_cogs'     => 0,
            'gross_profit'   => 0,
            'occurred_at'    => now(),
        ]);

        $this->expectException(\Illuminate\Validation\ValidationException::class);

        \Illuminate\Support\Facades\DB::transaction(function () use ($product, $user, $tx) {
            $lockedProduct = Product::where('id', $product->id)->lockForUpdate()->first();
            $this->stock->deductForSale($lockedProduct, 10, $user->id, $tx);
        });
    }

    // FR-16: Idempotensi client_uuid

    #[\PHPUnit\Framework\Attributes\Test]
    public function duplicate_client_uuid_returns_existing_transaction(): void
    {
        $kasir   = User::factory()->create(['role' => 'kasir']);
        $product = $this->makeProduct(['current_cost' => 11400, 'stock_qty' => 48, 'selling_price' => 22000]);
        $uuid    = \Illuminate\Support\Str::uuid()->toString();

        $payload = [
            'client_uuid'    => $uuid,
            'payment_method' => 'tunai',
            'paid_amount'    => 50000,
            'items'          => [['product_id' => $product->id, 'qty' => 1]],
        ];

        $r1 = $this->actingAs($kasir, 'sanctum')->postJson('/api/transactions', $payload);
        $r1->assertStatus(201);

        $stockAfterFirst = Product::find($product->id)->stock_qty;

        $r2 = $this->actingAs($kasir, 'sanctum')->postJson('/api/transactions', $payload);
        $r2->assertStatus(200);
        $r2->assertJson(['duplicate' => true]);

        $this->assertEquals($stockAfterFirst, Product::find($product->id)->stock_qty);
    }

    // FR-02: RBAC

    #[\PHPUnit\Framework\Attributes\Test]
    public function kasir_cannot_access_hpp_endpoint(): void
    {
        $kasir    = User::factory()->create(['role' => 'kasir']);
        $response = $this->actingAs($kasir, 'sanctum')->getJson('/api/hpp');
        $response->assertStatus(403);
    }

    #[\PHPUnit\Framework\Attributes\Test]
    public function manajer_cannot_access_checkout(): void
    {
        $manajer  = User::factory()->create(['role' => 'manajer']);
        $response = $this->actingAs($manajer, 'sanctum')->postJson('/api/transactions', []);
        $response->assertStatus(403);
    }

    // FR-06: Opname menyesuaikan stok

    #[\PHPUnit\Framework\Attributes\Test]
    public function opname_lock_adjusts_stock_and_creates_movement(): void
    {
        $admin   = User::factory()->create(['role' => 'admin']);
        $product = $this->makeProduct(['current_cost' => 11400, 'stock_qty' => 48, 'selling_price' => 22000]);

        $sessionResponse = $this->actingAs($admin, 'sanctum')
            ->postJson('/api/opname', ['session_date' => today()->toDateString()]);
        $sessionResponse->assertStatus(201);
        $sessionId = $sessionResponse->json('data.id');

        $this->actingAs($admin, 'sanctum')
            ->putJson("/api/opname/{$sessionId}/items", [
                'items' => [['product_id' => $product->id, 'physical_qty' => 45, 'note' => 'Hitung ulang']],
            ])->assertStatus(200);

        $this->actingAs($admin, 'sanctum')
            ->postJson("/api/opname/{$sessionId}/lock")
            ->assertStatus(200);

        $product->refresh();
        $this->assertEquals(45.0, $product->stock_qty);

        $movement = \App\Models\StockMovement::where('product_id', $product->id)
            ->where('type', 'opname')->first();
        $this->assertNotNull($movement);
        $this->assertEquals(-3.0, $movement->qty_change);
    }

    // FR-01: Login

    #[\PHPUnit\Framework\Attributes\Test]
    public function login_returns_token_and_role(): void
    {
        User::factory()->create([
            'username' => 'testuser',
            'password' => \Illuminate\Support\Facades\Hash::make('password123'),
            'role'     => 'kasir',
        ]);

        $this->postJson('/api/auth/login', ['username' => 'testuser', 'password' => 'password123'])
            ->assertStatus(200)
            ->assertJsonPath('data.user.role', 'kasir')
            ->assertJsonStructure(['data' => ['token', 'user']]);
    }

    #[\PHPUnit\Framework\Attributes\Test]
    public function login_fails_with_wrong_password(): void
    {
        User::factory()->create([
            'username' => 'testuser2',
            'password' => bcrypt('correct'),
            'role'     => 'admin',
        ]);
        $this->postJson('/api/auth/login', ['username' => 'testuser2', 'password' => 'wrong'])
            ->assertStatus(422);
    }

    // FR-08: FIFO across two lots

    #[\PHPUnit\Framework\Attributes\Test]
    public function fifo_consumes_oldest_batch_first_and_recalculates_cost(): void
    {
        Setting::setValue('hpp_method', 'fifo');
        $admin   = User::factory()->create(['role' => 'admin']);
        $kasir   = User::factory()->create(['role' => 'kasir']);
        $product = $this->makeProduct(['current_cost' => 0, 'stock_qty' => 0, 'selling_price' => 30000]);

        \Illuminate\Support\Facades\DB::transaction(function () use ($product, $admin) {
            $locked = Product::where('id', $product->id)->lockForUpdate()->first();
            $this->stock->recordRestock($locked, 5, 10000, 'Supplier A', null, $admin->id, now()->subDays(2)->toDateTimeString());
            $locked = Product::where('id', $product->id)->lockForUpdate()->first();
            $this->stock->recordRestock($locked, 5, 14000, 'Supplier B', null, $admin->id, now()->subDay()->toDateTimeString());
        });

        $tx = \App\Models\Transaction::create([
            'invoice_no'     => 'TRX-FIFO-0001',
            'user_id'        => $kasir->id,
            'subtotal'       => 0,
            'tax_amount'     => 0,
            'total'          => 0,
            'payment_method' => 'tunai',
            'paid_amount'    => 0,
            'change_amount'  => 0,
            'total_cogs'     => 0,
            'gross_profit'   => 0,
            'occurred_at'    => now(),
        ]);

        // Sell 7 units: 5 @ 10.000 + 2 @ 14.000 = 78.000
        [$unitCost, $lineCogs] = \Illuminate\Support\Facades\DB::transaction(function () use ($product, $kasir, $tx) {
            $locked = Product::where('id', $product->id)->lockForUpdate()->first();
            return $this->stock->deductForSale($locked, 7, $kasir->id, $tx);
        });

        $this->assertEquals(78000, $lineCogs);
        $product->refresh();
        $this->assertEquals(3, $product->stock_qty);
        $this->assertEquals(14000, $product->current_cost);
    }

    // FR-07: StockMovement append-only immutability

    #[\PHPUnit\Framework\Attributes\Test]
    public function stock_movement_cannot_be_updated_or_deleted(): void
    {
        $user    = User::factory()->create(['role' => 'admin']);
        $product = $this->makeProduct(['current_cost' => 10000, 'stock_qty' => 10]);

        $movement = \App\Models\StockMovement::create([
            'product_id'  => $product->id,
            'user_id'     => $user->id,
            'type'        => 'restock',
            'qty_before'  => 10,
            'qty_change'  => 5,
            'qty_after'   => 15,
            'cost_before' => 10000,
            'cost_after'  => 10000,
            'occurred_at' => now(),
        ]);

        $this->expectException(\RuntimeException::class);
        $movement->update(['qty_change' => 99]);
    }

    // FR-02 & Data filtering: Manajer blocked from /api/products & Kasir POS hides HPP

    #[\PHPUnit\Framework\Attributes\Test]
    public function manajer_cannot_access_products_endpoint(): void
    {
        $manajer = User::factory()->create(['role' => 'manajer']);
        $this->actingAs($manajer, 'sanctum')
            ->getJson('/api/products')
            ->assertStatus(403);
    }

    #[\PHPUnit\Framework\Attributes\Test]
    public function kasir_pos_products_hides_current_cost(): void
    {
        $kasir = User::factory()->create(['role' => 'kasir']);
        $this->makeProduct(['current_cost' => 11400, 'stock_qty' => 20, 'selling_price' => 22000]);

        $response = $this->actingAs($kasir, 'sanctum')->getJson('/api/products/pos');
        $response->assertStatus(200);
        $first = $response->json('data.0');
        $this->assertArrayNotHasKey('current_cost', $first);
    }

    // FR-03: Selling price must exceed HPP

    #[\PHPUnit\Framework\Attributes\Test]
    public function selling_price_must_exceed_hpp(): void
    {
        $admin   = User::factory()->create(['role' => 'admin']);
        $product = $this->makeProduct(['current_cost' => 15000, 'stock_qty' => 10, 'selling_price' => 25000]);

        $this->actingAs($admin, 'sanctum')
            ->putJson("/api/products/{$product->id}", ['selling_price' => 12000])
            ->assertStatus(422)
            ->assertJsonPath('message', 'Harga jual harus lebih besar dari HPP.');
    }

    // FR-16: Offline sync batch

    #[\PHPUnit\Framework\Attributes\Test]
    public function offline_sync_handles_accepted_duplicate_and_failed(): void
    {
        $kasir   = User::factory()->create(['role' => 'kasir']);
        $product = $this->makeProduct(['current_cost' => 10000, 'stock_qty' => 5, 'selling_price' => 20000]);
        $uuid1   = \Illuminate\Support\Str::uuid()->toString();
        $uuid2   = \Illuminate\Support\Str::uuid()->toString();

        // First sync: 1 accepted, 1 failed (stock insufficient)
        $res1 = $this->actingAs($kasir, 'sanctum')->postJson('/api/transactions/sync', [
            'transactions' => [
                [
                    'client_uuid'    => $uuid1,
                    'occurred_at'    => now()->subMinutes(10)->toIso8601String(),
                    'payment_method' => 'qris',
                    'paid_amount'    => 44000,
                    'items'          => [['product_id' => $product->id, 'qty' => 2]],
                ],
                [
                    'client_uuid'    => $uuid2,
                    'occurred_at'    => now()->subMinutes(5)->toIso8601String(),
                    'payment_method' => 'qris',
                    'paid_amount'    => 220000,
                    'items'          => [['product_id' => $product->id, 'qty' => 10]],
                ],
            ],
        ]);

        $res1->assertStatus(200)
            ->assertJsonPath('data.0.status', 'accepted')
            ->assertJsonPath('data.1.status', 'failed');

        // Re-sync uuid1 -> duplicate
        $res2 = $this->actingAs($kasir, 'sanctum')->postJson('/api/transactions/sync', [
            'transactions' => [
                [
                    'client_uuid'    => $uuid1,
                    'occurred_at'    => now()->subMinutes(10)->toIso8601String(),
                    'payment_method' => 'qris',
                    'paid_amount'    => 44000,
                    'items'          => [['product_id' => $product->id, 'qty' => 2]],
                ],
            ],
        ]);

        $res2->assertStatus(200)
            ->assertJsonPath('data.0.status', 'duplicate');
    }
}
